"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { BookOpen, FileText, Layers, Sparkles } from "lucide-react";
import { useAuth } from "@/components/AuthContext";
import { StatusBadge } from "@/components/StatusBadge";
import { fetchNotes, fetchSubjects } from "@/lib/api";
import type { NoteContribution, Subject } from "@/lib/subjects";
import { formatDate } from "@/lib/utils";

export function TeacherDashboard() {
  const { user } = useAuth();
  const [notes, setNotes] = useState<NoteContribution[]>([]);
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    Promise.all([fetchNotes({}, { forceRefresh: true, userId: user?.id }), fetchSubjects()])
      .then(([noteResult, subjectList]) => {
        if (!active) return;
        if (noteResult.ok) setNotes(noteResult.notes);
        setSubjects(subjectList);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, [user?.id]);

  const modules = useMemo(() => subjects.flatMap((subject) =>
    subject.modules.map((module) => {
      const contributions = notes.filter((note) =>
        note.subjectId === subject.id && note.moduleNumber === module.number
      );
      return {
        key: `${subject.id}-${module.number}`,
        subject,
        module,
        contributions,
        sections: Array.from(new Set(contributions.map((note) => note.contributorSection))),
      };
    })
  ), [subjects, notes]);

  const pendingCount = notes.filter((note) => note.aiStatus === "Pending AI Analysis").length;

  return (
    <div className="space-y-7">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-border pb-5">
        <div>
          <p className="mb-1 text-xs font-bold uppercase tracking-wider text-primary">Faculty workspace</p>
          <h1 className="font-display text-3xl font-bold text-fg">Welcome, {user?.fullName ?? "Faculty Member"}</h1>
          <p className="mt-1 text-sm text-fg-muted">Review module contributions and coordinate the final academic notes.</p>
        </div>
        <Link href="/ai-desk" className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2.5 text-sm font-bold text-on-primary">
          <Sparkles className="size-4" aria-hidden="true" /> Open Module Synthesis
        </Link>
      </div>

      <section className="grid gap-4 sm:grid-cols-3">
        <div className="rounded-xl border border-border bg-surface p-5">
          <div className="flex items-center gap-2 text-sm text-fg-muted"><FileText className="size-4" /> Total contributions</div>
          <p className="mt-2 font-display text-3xl font-bold text-fg">{notes.length}</p>
        </div>
        <div className="rounded-xl border border-border bg-surface p-5">
          <div className="flex items-center gap-2 text-sm text-fg-muted"><Layers className="size-4" /> Modules with submissions</div>
          <p className="mt-2 font-display text-3xl font-bold text-fg">{modules.filter((m) => m.contributions.length > 0).length}</p>
        </div>
        <div className="rounded-xl border border-border bg-surface p-5">
          <div className="flex items-center gap-2 text-sm text-fg-muted"><BookOpen className="size-4" /> Awaiting synthesis</div>
          <p className="mt-2 font-display text-3xl font-bold text-fg">{pendingCount}</p>
        </div>
      </section>

      <section className="overflow-hidden rounded-xl border border-border bg-surface">
        <div className="border-b border-border px-5 py-4">
          <h2 className="font-display text-xl font-bold text-fg">Module contribution overview</h2>
          <p className="mt-1 text-xs text-fg-muted">Contributions are grouped by subject and module. Synthesis should begin only when the module's submissions are ready.</p>
        </div>
        {loading ? (
          <p className="p-6 text-sm text-fg-muted">Loading module contributions...</p>
        ) : (
          <div className="divide-y divide-border">
            {modules.filter((module) => module.contributions.length > 0).map((entry) => (
              <div key={entry.key} className="flex flex-wrap items-center justify-between gap-4 px-5 py-4">
                <div className="min-w-0">
                  <p className="font-semibold text-fg">{entry.subject.name} · Module {entry.module.number}</p>
                  <p className="mt-0.5 text-xs text-fg-muted">{entry.module.title}</p>
                  <p className="mt-1 text-xs text-fg-subtle">{entry.contributions.length} PDF(s) · Sections: {entry.sections.join(", ")}</p>
                </div>
                <Link href={`/library?subject=${encodeURIComponent(entry.subject.id)}&module=${entry.module.number}`} className="text-sm font-bold text-primary hover:underline">
                  Review submissions
                </Link>
              </div>
            ))}
            {modules.every((module) => module.contributions.length === 0) && (
              <p className="p-6 text-sm text-fg-muted">No student contributions have been uploaded yet.</p>
            )}
          </div>
        )}
      </section>

      <section className="overflow-hidden rounded-xl border border-border bg-surface">
        <div className="border-b border-border px-5 py-4">
          <h2 className="font-display text-xl font-bold text-fg">Latest student contributions</h2>
        </div>
        {notes.slice(0, 8).map((note) => (
          <div key={note.id} className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-5 py-3 last:border-0">
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-fg">{note.topic}</p>
              <p className="mt-0.5 text-xs text-fg-muted">{note.subjectName} · Module {note.moduleNumber} · {note.contributorSection} · {formatDate(note.createdAt)}</p>
            </div>
            <StatusBadge status={note.aiStatus} />
          </div>
        ))}
      </section>
    </div>
  );
}
