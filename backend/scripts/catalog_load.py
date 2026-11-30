"""Measure catalog response latency with a configurable virtual-user load."""

import argparse
import os
import statistics
import threading
import time
import urllib.error
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from urllib.parse import urlsplit


def percentile(values, fraction):
    if not values:
        return float("inf")
    ordered = sorted(values)
    index = max(0, min(len(ordered) - 1, int((len(ordered) - 1) * fraction + 0.999999)))
    return ordered[index]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--url", default="http://127.0.0.1:8000/api/catalog/")
    parser.add_argument("--concurrency", type=int, default=500)
    parser.add_argument("--duration", type=int, default=900, help="Sustained test duration in seconds.")
    parser.add_argument("--think-time", type=float, default=20.0, help="Seconds between a virtual user's catalog refreshes.")
    parser.add_argument("--max-p95", type=float, default=3.0)
    parser.add_argument("--max-error-rate", type=float, default=0.01)
    args = parser.parse_args()
    if args.concurrency < 1 or args.duration < 1 or args.think_time < 0:
        parser.error("concurrency and duration must be positive, and think-time cannot be negative")
    parsed_url = urlsplit(args.url)
    local_host = parsed_url.hostname in ("127.0.0.1", "localhost", "::1")
    if not (parsed_url.scheme == "https" or (parsed_url.scheme == "http" and local_host)):
        parser.error("Use localhost or an explicit HTTPS staging URL; do not load-test production data.")
    if parsed_url.username or parsed_url.password or parsed_url.query or parsed_url.fragment:
        parser.error("Keep credentials out of the URL; pass a staging access token through MEDIFIND_LOAD_TOKEN.")

    token = os.getenv("MEDIFIND_LOAD_TOKEN", "")
    headers = {"Accept": "application/json", "User-Agent": "MediFind-catalog-load-check/1.0"}
    if token:
        headers["Authorization"] = f"Bearer {token}"

    latencies = []
    failures = []
    lock = threading.Lock()
    start_gate = threading.Barrier(args.concurrency + 1)
    stop = threading.Event()

    def virtual_user():
        start_gate.wait()
        while not stop.is_set():
            started = time.perf_counter()
            try:
                with urllib.request.urlopen(urllib.request.Request(args.url, headers=headers), timeout=15) as response:
                    response.read()
                    elapsed = time.perf_counter() - started
                    with lock:
                        latencies.append(elapsed)
                        if response.status < 200 or response.status >= 300:
                            failures.append(response.status)
            except (OSError, urllib.error.URLError) as error:
                with lock:
                    failures.append(type(error).__name__)
            stop.wait(args.think_time)

    with ThreadPoolExecutor(max_workers=args.concurrency) as pool:
        workers = [pool.submit(virtual_user) for _ in range(args.concurrency)]
        start_gate.wait()
        time.sleep(args.duration)
        stop.set()
        for worker in workers:
            worker.result()

    total = len(latencies) + len(failures)
    error_rate = len(failures) / total if total else 1.0
    p50 = percentile(latencies, 0.50)
    p95 = percentile(latencies, 0.95)
    maximum = max(latencies, default=float("inf"))
    print(f"URL: {parsed_url.scheme}://{parsed_url.netloc}{parsed_url.path}")
    print(f"Virtual users: {args.concurrency}; duration: {args.duration}s; think time: {args.think_time:g}s")
    print(f"Requests: {total}; failures: {len(failures)} ({error_rate:.2%})")
    print(f"Latency seconds: p50={p50:.3f}, p95={p95:.3f}, max={maximum:.3f}")
    passed = bool(latencies) and p95 <= args.max_p95 and error_rate <= args.max_error_rate
    print(f"Acceptance: {'PASS' if passed else 'FAIL'} (p95 <= {args.max_p95:g}s, errors <= {args.max_error_rate:.2%})")
    return 0 if passed else 1


if __name__ == "__main__":
    raise SystemExit(main())
