from datetime import datetime, timedelta, timezone
from pathlib import Path

from cryptography.hazmat.primitives.asymmetric import rsa
from fastapi.testclient import TestClient
import pymupdf
import jwt
import pytest

from app import ai as ai_mod
from app.auth import FirebaseVerifier
from app.config import Settings
from app.main import create_app


@pytest.fixture()
def rsa_keys():
    priv = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    return priv, priv.public_key()


def sign_firebase_jwt(
    private_key,
    *,
    kid: str = "test-kid",
    project_id: str = "batchnotes-c3d9f",
    uid: str = "uid-aarav",
    email: str = "aarav@tint.edu.in",
    name: str = "Aarav Sen",
    exp_delta_seconds: int = 3600,
) -> str:
    now = datetime.now(timezone.utc)
    payload = {
        "aud": project_id,
        "iss": f"https://securetoken.google.com/{project_id}",
        "sub": uid,
        "email": email,
        "email_verified": True,
        "name": name,
        "iat": int((now - timedelta(seconds=10)).timestamp()),
        "exp": int((now + timedelta(seconds=exp_delta_seconds)).timestamp()),
        "firebase": {"sign_in_provider": "google.com"},
    }
    return jwt.encode(payload, private_key, algorithm="RS256", headers={"kid": kid})


def make_pdf_bytes(text: str) -> bytes:
    doc = pymupdf.open()
    page = doc.new_page()
    page.insert_text((72, 72), text)
    data = doc.tobytes()
    doc.close()
    return data


@pytest.fixture()
def client(tmp_path: Path, rsa_keys) -> tuple[TestClient, object]:
    priv, pub = rsa_keys
    settings = Settings(
        port=8000,
        data_dir=tmp_path / "data",
        uploads_dir=tmp_path / "uploads",
        firebase_project_id="batchnotes-c3d9f",
        gemini_api_key="",
        open_ai_api_key="",
        cors_origins=("*",),
        max_upload_bytes=1024 * 1024,
    )
    verifier = FirebaseVerifier("batchnotes-c3d9f", fixed_keys={"test-kid": pub})
    app = create_app(settings=settings, verifier=verifier)
    return TestClient(app), priv


def test_public_endpoints(client):
    tc, _ = client
    root = tc.get("/")
    assert root.status_code == 200
    assert root.json()["ok"] is True
    assert root.json()["health"] == "/api/v1/health"

    h = tc.get("/api/v1/health")
    assert h.json()["storageReady"] is True
    assert h.status_code == 200
    assert h.json()["ok"] is True

    subs = tc.get("/api/v1/subjects")
    assert subs.status_code == 200
    assert len(subs.json()["subjects"]) == 14

    ai_st = tc.get("/api/v1/ai/status")
    assert ai_st.status_code == 200
    assert ai_st.json()["provider"] == "server-heuristic-preview"


def test_firebase_jwt_validation_and_duplicate_student_id(client):
    tc, priv = client
    assert tc.get("/api/v1/notes").status_code == 401

    expired = sign_firebase_jwt(priv, exp_delta_seconds=-60)
    wrong_aud = sign_firebase_jwt(priv, project_id="other-project")
    valid = sign_firebase_jwt(priv, uid="uid-aarav", email="aarav@tint.edu.in", name="Aarav Sen")
    tampered = valid[:-4] + "AAAA"

    for bad in (expired, wrong_aud, tampered):
        assert tc.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {bad}"}).status_code == 401

    # Only verified student-domain and faculty-domain identities are admitted.
    personal = sign_firebase_jwt(priv, uid="uid-personal", email="person@gmail.com")
    denied = tc.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {personal}"})
    assert denied.status_code == 403

    teacher_token = sign_firebase_jwt(priv, uid="uid-teacher", email="faculty@tict.edu.in", name="Faculty Member")
    teacher_me = tc.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {teacher_token}"})
    assert teacher_me.status_code == 200
    assert teacher_me.json()["user"]["role"] == "teacher"
    assert teacher_me.json()["needsProfileCompletion"] is False

    me = tc.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {valid}"})
    assert me.status_code == 200
    assert me.json()["user"]["role"] == "student"
    assert me.json()["needsProfileCompletion"] is True

    # Names are taken from the verified Google profile, not arbitrary form input.
    mismatched_name = tc.put(
        "/api/v1/auth/me",
        headers={"Authorization": f"Bearer {valid}"},
        json={"fullName": "Random Person", "studentId": "24CSE099", "section": "CSE 2"},
    )
    assert mismatched_name.status_code == 400
    fake_name_token = sign_firebase_jwt(
        priv, uid="uid-fake-name", email="fake-name@tint.edu.in", name="asdfgh qwerty"
    )
    fake_name = tc.put(
        "/api/v1/auth/me",
        headers={"Authorization": f"Bearer {fake_name_token}"},
        json={"fullName": "asdfgh qwerty", "studentId": "24CSE098", "section": "CSE 2"},
    )
    assert fake_name.status_code == 400

    # Cannot upload notes before completing profile
    pdf = make_pdf_bytes("Kirchhoff Voltage Law Notes for CSE")
    blocked = tc.post(
        "/api/v1/notes",
        headers={"Authorization": f"Bearer {valid}"},
        data={"subjectId": "bee", "moduleNumber": "1", "topic": "KVL Notes", "section": "CSE 2"},
        files={"file": ("kvl.pdf", pdf, "application/pdf")},
    )
    assert blocked.status_code == 400

    saved = tc.put(
        "/api/v1/auth/me",
        headers={"Authorization": f"Bearer {valid}"},
        json={"fullName": "Aarav Sen", "studentId": "24cse010", "section": "CSE 2"},
    )
    assert saved.status_code == 200
    assert saved.json()["user"]["studentId"] == "24CSE010"
    assert saved.json()["needsProfileCompletion"] is False

    # Second student claiming same Student ID gets 409 Conflict
    meera_tok = sign_firebase_jwt(priv, uid="uid-meera", email="meera@tint.edu.in", name="Meera Das")
    dup = tc.put(
        "/api/v1/auth/me",
        headers={"Authorization": f"Bearer {meera_tok}"},
        json={"fullName": "Meera Das", "studentId": "24CSE010", "section": "CSE 4"},
    )
    assert dup.status_code == 409


def test_upload_search_download_ai_and_owner_delete(client, tmp_path: Path):
    tc, priv = client
    aarav = sign_firebase_jwt(priv, uid="uid-aarav", email="aarav@tint.edu.in", name="Aarav Sen")
    meera = sign_firebase_jwt(priv, uid="uid-meera", email="meera@tint.edu.in", name="Meera Das")
    faculty = sign_firebase_jwt(priv, uid="uid-faculty", email="faculty@tict.edu.in", name="Faculty Member")

    assert tc.put(
        "/api/v1/auth/me",
        headers={"Authorization": f"Bearer {aarav}"},
        json={"fullName": "Aarav Sen", "studentId": "24CSE010", "section": "CSE 2"},
    ).status_code == 200
    assert tc.put(
        "/api/v1/auth/me",
        headers={"Authorization": f"Bearer {meera}"},
        json={"fullName": "Meera Das", "studentId": "24CSE011", "section": "CSE 4"},
    ).status_code == 200
    assert tc.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {faculty}"}).status_code == 200

    # An empty assignment table must fail closed: faculty see no notes or documents
    # and cannot synthesize any subject until an explicit assignment is provisioned.
    unassigned_notes = tc.get("/api/v1/notes", headers={"Authorization": f"Bearer {faculty}"})
    assert unassigned_notes.status_code == 200
    assert unassigned_notes.json()["notes"] == []
    unassigned_docs = tc.get("/api/v1/module-documents", headers={"Authorization": f"Bearer {faculty}"})
    assert unassigned_docs.status_code == 200
    assert unassigned_docs.json()["documents"] == []
    unassigned_synth = tc.post(
        "/api/v1/ai/synthesize",
        headers={"Authorization": f"Bearer {faculty}"},
        json={"subjectId": "bee", "moduleNumber": 2},
    )
    assert unassigned_synth.status_code == 403

    with tc.app.state.database.connect() as conn:
        conn.execute(
            """
            INSERT INTO faculty_assignments (id, faculty_id, subject_id, section, active, created_at, updated_at)
            VALUES (?, ?, ?, ?, TRUE, ?, ?)
            """,
            ("assign-faculty-bee-cse2", "uid-faculty", "bee", "CSE 2", "2026-12-11T00:00:00Z", "2026-12-11T00:00:00Z"),
        )

    # A student cannot spoof another section during upload.
    wrong_section = tc.post(
        "/api/v1/notes",
        headers={"Authorization": f"Bearer {aarav}"},
        data={"subjectId": "bee", "moduleNumber": "1", "topic": "Wrong Section", "section": "CSE 4"},
        files={"file": ("placeholder.pdf", b"%PDF-placeholder", "application/pdf")},
    )
    assert wrong_section.status_code == 403

    # Validation checks: non-PDF extension, fake PDF bytes, oversized upload
    assert (
        tc.post(
            "/api/v1/notes",
            headers={"Authorization": f"Bearer {aarav}"},
            data={"subjectId": "bee", "moduleNumber": "1", "topic": "Bad Ext", "section": "CSE 2"},
            files={"file": ("notes.txt", b"hello", "text/plain")},
        ).status_code
        == 400
    )
    assert (
        tc.post(
            "/api/v1/notes",
            headers={"Authorization": f"Bearer {aarav}"},
            data={"subjectId": "bee", "moduleNumber": "1", "topic": "Fake PDF", "section": "CSE 2"},
            files={"file": ("fake.pdf", b"not actually a pdf", "application/pdf")},
        ).status_code
        == 400
    )
    assert (
        tc.post(
            "/api/v1/notes",
            headers={"Authorization": f"Bearer {aarav}"},
            data={"subjectId": "bee", "moduleNumber": "1", "topic": "Too Big", "section": "CSE 2"},
            files={"file": ("huge.pdf", b"%PDF-" + b"0" * (1024 * 1024 + 10), "application/pdf")},
        ).status_code
        == 413
    )

    pdf = make_pdf_bytes("Kirchhoff Voltage Law states the algebraic sum of voltages in a closed loop is zero.")
    created = tc.post(
        "/api/v1/notes",
        headers={"Authorization": f"Bearer {aarav}"},
        data={
            "subjectId": "bee",
            "moduleNumber": "2",
            "topic": "KVL & Mesh Analysis",
            "section": "CSE 2",
            "description": "Lecture summary",
        },
        files={"file": ("../../evil\r\nmesh.pdf", pdf, "application/pdf")},
    )
    assert created.status_code == 201
    note = created.json()["note"]
    note_id = note["id"]
    assert "Kirchhoff Voltage Law" in note["extractedPdfText"]
    other_section_note = tc.post(
        "/api/v1/notes",
        headers={"Authorization": f"Bearer {meera}"},
        data={"subjectId": "bee", "moduleNumber": "2", "topic": "Capacitance", "section": "CSE 4"},
        files={"file": ("capacitance.pdf", pdf, "application/pdf")},
    )
    assert other_section_note.status_code == 201
    other_section_note_id = other_section_note.json()["note"]["id"]
    assert "\r" not in note["fileName"] and "/" not in note["fileName"]

    # List omits extractedPdfText while detail includes it
    listed = tc.get("/api/v1/notes?query=Kirchhoff", headers={"Authorization": f"Bearer {meera}"})
    assert listed.status_code == 200
    # Both uploaded PDFs contain the same extracted phrase, so both must match.
    assert len(listed.json()["notes"]) == 2
    assert all("extractedPdfText" not in item for item in listed.json()["notes"])

    detail = tc.get(f"/api/v1/notes/{note_id}", headers={"Authorization": f"Bearer {meera}"})
    assert detail.status_code == 200
    assert "Kirchhoff Voltage Law" in detail.json()["note"]["extractedPdfText"]

    dl = tc.get(f"/api/v1/notes/{note_id}/download", headers={"Authorization": f"Bearer {meera}"})
    assert dl.status_code == 200
    assert dl.content == pdf
    assert "attachment" in dl.headers.get("content-disposition", "")

    inline_dl = tc.get(f"/api/v1/notes/{note_id}/download?inline=true", headers={"Authorization": f"Bearer {meera}"})
    assert inline_dl.status_code == 200
    assert inline_dl.content == pdf
    assert "inline" in inline_dl.headers.get("content-disposition", "")

    # Owner can edit metadata; non-owner gets 403
    assert (
        tc.patch(
            f"/api/v1/notes/{note_id}",
            headers={"Authorization": f"Bearer {meera}"},
            json={"topic": "Hijacked Topic"},
        ).status_code
        == 403
    )
    edited = tc.patch(
        f"/api/v1/notes/{note_id}",
        headers={"Authorization": f"Bearer {aarav}"},
        json={"topic": "KVL & Nodal Analysis", "description": "Updated lecture summary"},
    )
    assert edited.status_code == 200
    assert edited.json()["note"]["topic"] == "KVL & Nodal Analysis"
    assert edited.json()["note"]["description"] == "Updated lecture summary"
    moved_section = tc.patch(
        f"/api/v1/notes/{note_id}",
        headers={"Authorization": f"Bearer {aarav}"},
        json={"section": "CSE 4"},
    )
    assert moved_section.status_code == 403

    # Missing file returns standardized error envelope
    missing_file = tc.post(
        "/api/v1/notes",
        headers={"Authorization": f"Bearer {aarav}"},
        data={"subjectId": "bee", "moduleNumber": "2", "topic": "No PDF", "section": "CSE 2"},
    )
    assert missing_file.status_code == 400
    assert missing_file.json()["ok"] is False
    assert isinstance(missing_file.json()["error"], str) and missing_file.json()["error"]

    # AI analysis ignores any spoofed outcome field
    analyzed = tc.post(
        "/api/v1/ai/analyze",
        headers={"Authorization": f"Bearer {meera}"},
        json={"noteId": note_id, "outcome": "Needs Review"},
    )
    assert analyzed.status_code == 410

    # Students cannot start synthesis; faculty can.
    denied_synth = tc.post(
        "/api/v1/ai/synthesize",
        headers={"Authorization": f"Bearer {meera}"},
        json={"subjectId": "bee", "moduleNumber": 2},
    )
    assert denied_synth.status_code == 403
    synth = tc.post(
        "/api/v1/ai/synthesize",
        headers={"Authorization": f"Bearer {faculty}"},
        json={"subjectId": "bee", "moduleNumber": 2},
    )
    assert synth.status_code == 200
    assert synth.json()["contributionCount"] == 1
    document_id = synth.json()["document"]["id"]
    assert synth.json()["document"]["status"] == "draft"
    faculty_note_list = tc.get("/api/v1/notes", headers={"Authorization": f"Bearer {faculty}"})
    assert faculty_note_list.status_code == 200
    assert len(faculty_note_list.json()["notes"]) == 1
    assert faculty_note_list.json()["notes"][0]["contributorSection"] == "CSE 2"
    assert tc.get(
        f"/api/v1/notes/{other_section_note_id}",
        headers={"Authorization": f"Bearer {faculty}"},
    ).status_code == 404

    # Students can see only published module documents.
    assert tc.get("/api/v1/module-documents", headers={"Authorization": f"Bearer {meera}"}).json()["documents"] == []
    faculty_docs = tc.get("/api/v1/module-documents", headers={"Authorization": f"Bearer {faculty}"})
    assert faculty_docs.status_code == 200
    assert len(faculty_docs.json()["documents"]) == 1
    assert tc.get(
        f"/api/v1/module-documents/{document_id}/download",
        headers={"Authorization": f"Bearer {meera}"},
    ).status_code == 404
    assert tc.patch(
        f"/api/v1/module-documents/{document_id}",
        headers={"Authorization": f"Bearer {meera}"},
        json={"status": "published"},
    ).status_code == 403
    published = tc.patch(
        f"/api/v1/module-documents/{document_id}",
        headers={"Authorization": f"Bearer {faculty}"},
        json={"status": "published"},
    )
    assert published.status_code == 200
    assert published.json()["document"]["status"] == "published"
    student_docs = tc.get("/api/v1/module-documents", headers={"Authorization": f"Bearer {meera}"})
    assert len(student_docs.json()["documents"]) == 1
    student_pdf = tc.get(
        f"/api/v1/module-documents/{document_id}/download",
        headers={"Authorization": f"Bearer {meera}"},
    )
    assert student_pdf.status_code == 200
    assert student_pdf.headers["content-type"] == "application/pdf"
    discarded = tc.patch(
        f"/api/v1/module-documents/{document_id}",
        headers={"Authorization": f"Bearer {faculty}"},
        json={"status": "discarded"},
    )
    assert discarded.status_code == 200
    assert tc.get("/api/v1/module-documents", headers={"Authorization": f"Bearer {meera}"}).json()["documents"] == []

    # Non-owner delete forbidden (403)
    assert tc.delete(f"/api/v1/notes/{note_id}", headers={"Authorization": f"Bearer {meera}"}).status_code == 403

    # Owner delete succeeds and cleans disk
    assert tc.delete(f"/api/v1/notes/{note_id}", headers={"Authorization": f"Bearer {aarav}"}).status_code == 200
    assert tc.delete(
        f"/api/v1/notes/{other_section_note_id}",
        headers={"Authorization": f"Bearer {meera}"},
    ).status_code == 200
    remaining_pdfs = list((tmp_path / "uploads").rglob("*.pdf"))
    assert len(remaining_pdfs) == 1  # The generated module PDF is retained; the student source was deleted.


def test_live_ai_failure_returns_explicit_warning(tmp_path: Path, rsa_keys, monkeypatch):
    priv, pub = rsa_keys
    settings = Settings(
        port=8000,
        data_dir=tmp_path / "data",
        uploads_dir=tmp_path / "uploads",
        firebase_project_id="batchnotes-c3d9f",
        gemini_api_key="fake-test-key",
        open_ai_api_key="",
        cors_origins=("*",),
    )
    verifier = FirebaseVerifier("batchnotes-c3d9f", fixed_keys={"test-kid": pub})
    tc = TestClient(create_app(settings=settings, verifier=verifier))
    tok = sign_firebase_jwt(priv, uid="uid-student", email="student@tint.edu.in")
    faculty_tok = sign_firebase_jwt(priv, uid="uid-faculty", email="faculty@tict.edu.in", name="Faculty Member")
    tc.put(
        "/api/v1/auth/me",
        headers={"Authorization": f"Bearer {tok}"},
        json={"fullName": "Aarav Sen", "studentId": "24CSE010", "section": "CSE 2"},
    )
    assert tc.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {faculty_tok}"}).status_code == 200
    pdf = make_pdf_bytes("Wave Optics interference and diffraction fundamentals for CSE.")
    note_id = tc.post(
        "/api/v1/notes",
        headers={"Authorization": f"Bearer {tok}"},
        data={"subjectId": "physics", "moduleNumber": "2", "topic": "Wave Optics", "section": "CSE 2"},
        files={"file": ("optics.pdf", pdf, "application/pdf")},
    ).json()["note"]["id"]

    async def fake_fail(*_args, **_kwargs):
        return None, "Gemini HTTP 503"

    # Faculty must have an explicit subject + section assignment before synthesis.
    with tc.app.state.database.connect() as conn:
        conn.execute(
            """
            INSERT INTO faculty_assignments (id, faculty_id, subject_id, section, active, created_at, updated_at)
            VALUES (?, ?, ?, ?, TRUE, ?, ?)
            """,
            ("assign-faculty-physics-cse2", "uid-faculty", "physics", "CSE 2", "2026-12-11T00:00:00Z", "2026-12-11T00:00:00Z"),
        )

    monkeypatch.setattr(ai_mod, "_call_gemini", fake_fail)
    res = tc.post(
        "/api/v1/ai/synthesize",
        headers={"Authorization": f"Bearer {faculty_tok}"},
        json={"subjectId": "physics", "moduleNumber": 2},
    )
    assert res.status_code == 200
    assert "warning" in res.json()
    assert "Gemini HTTP 503" in res.json()["warning"]
