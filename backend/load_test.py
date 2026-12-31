#!/usr/bin/env python3
"""Small, read-only BatchNotes API load test.

Run from the repository root:
    python backend/load_test.py
    python backend/load_test.py --requests 200 --concurrency 10

Remote targets require HTTPS and an explicit --allow-remote flag. The script
only calls the public, read-only /api/v1/health and /api/v1/subjects endpoints.
"""

from __future__ import annotations

import argparse
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
import ipaddress
import math
import statistics
import time
from urllib.error import HTTPError, URLError
from urllib.parse import urlparse
from urllib.request import Request, urlopen


ENDPOINTS = ("/api/v1/health", "/api/v1/subjects")
DEFAULT_BASE_URL = "http://127.0.0.1:8000"
MAX_REQUESTS = 1_000
MAX_CONCURRENCY = 20


def _is_loopback(hostname: str | None) -> bool:
    if not hostname:
        return False
    if hostname.lower() == "localhost":
        return True
    try:
        return ipaddress.ip_address(hostname).is_loopback
    except ValueError:
        return False


def _request(url: str, timeout: float) -> tuple[int | None, float, str | None]:
    started = time.perf_counter()
    request = Request(
        url,
        headers={
            "Accept": "application/json",
            "User-Agent": "BatchNotes-LoadTest/1.0",
        },
    )
    try:
        with urlopen(request, timeout=timeout) as response:
            response.read(1_000_000)
            status = response.status
            error = None
    except HTTPError as exc:
        status = exc.code
        error = f"HTTP {exc.code}"
    except (URLError, TimeoutError, OSError) as exc:
        status = None
        error = str(exc)

    return status, time.perf_counter() - started, error


def _percentile(values: list[float], percentile: float) -> float:
    ordered = sorted(values)
    index = max(0, math.ceil(percentile * len(ordered)) - 1)
    return ordered[index]


def _parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Run a bounded BatchNotes API load test.")
    parser.add_argument("--base-url", default=DEFAULT_BASE_URL, help="API origin (default: local FastAPI server).")
    parser.add_argument("--requests", type=int, default=100, help=f"Total requests, 1-{MAX_REQUESTS}.")
    parser.add_argument(
        "--concurrency",
        type=int,
        default=5,
        help=f"Concurrent workers, 1-{MAX_CONCURRENCY}.",
    )
    parser.add_argument("--timeout", type=float, default=10.0, help="Per-request timeout in seconds.")
    parser.add_argument(
        "--allow-remote",
        action="store_true",
        help="Allow an HTTPS staging target outside localhost.",
    )
    args = parser.parse_args()

    parsed = urlparse(args.base_url)
    if parsed.scheme not in {"http", "https"} or not parsed.hostname or parsed.username or parsed.password:
        parser.error("--base-url must be a valid HTTP(S) URL without embedded credentials.")
    if parsed.query or parsed.fragment:
        parser.error("--base-url must not contain a query string or fragment.")
    if not 1 <= args.requests <= MAX_REQUESTS:
        parser.error(f"--requests must be between 1 and {MAX_REQUESTS}.")
    if not 1 <= args.concurrency <= MAX_CONCURRENCY:
        parser.error(f"--concurrency must be between 1 and {MAX_CONCURRENCY}.")
    if not 0.1 <= args.timeout <= 30:
        parser.error("--timeout must be between 0.1 and 30 seconds.")

    if not _is_loopback(parsed.hostname):
        if not args.allow_remote:
            parser.error("Remote target blocked. Use a local URL or add --allow-remote for staging.")
        if parsed.scheme != "https":
            parser.error("Remote targets must use HTTPS.")

    args.base_url = args.base_url.rstrip("/")
    return args


def main() -> int:
    args = _parse_args()
    jobs = [
        (index, ENDPOINTS[index % len(ENDPOINTS)])
        for index in range(args.requests)
    ]
    results: list[tuple[str, int | None, float, str | None]] = []

    started = time.perf_counter()
    with ThreadPoolExecutor(max_workers=args.concurrency) as executor:
        futures = [
            executor.submit(_request, f"{args.base_url}{path}", args.timeout)
            for _, path in jobs
        ]
        for (_, path), future in zip(jobs, futures):
            status, elapsed, error = future.result()
            results.append((path, status, elapsed, error))
    total_seconds = time.perf_counter() - started

    latencies = [elapsed for _, _, elapsed, _ in results]
    successful = sum(status is not None and 200 <= status < 300 for _, status, _, _ in results)
    failures = len(results) - successful
    statuses = Counter(str(status) if status is not None else "connection-error" for _, status, _, _ in results)

    print(f"Target:       {args.base_url}")
    print(f"Requests:     {len(results)}")
    print(f"Concurrency:  {args.concurrency}")
    print(f"Successful:   {successful}")
    print(f"Failed:       {failures}")
    print(f"Throughput:   {len(results) / total_seconds:.2f} requests/second")
    print(f"Latency avg:  {statistics.mean(latencies) * 1000:.1f} ms")
    print(f"Latency p50:  {_percentile(latencies, 0.50) * 1000:.1f} ms")
    print(f"Latency p95:  {_percentile(latencies, 0.95) * 1000:.1f} ms")
    print(f"Latency max:  {max(latencies) * 1000:.1f} ms")
    print(f"HTTP results: {dict(statuses)}")

    for path, status, _, error in results:
        if error:
            print(f"Failure: {path} ({status if status is not None else 'no response'}): {error}")

    return 0 if failures == 0 else 1


if __name__ == "__main__":
    raise SystemExit(main())
