# Catalog performance acceptance

The functional requirement calls for 500 simultaneous catalog searches with results in three seconds. The measurable acceptance target used for this implementation is:

- 500 virtual users start together and run for 15 minutes.
- Each virtual user refreshes its catalog every 20 seconds.
- Successful response latency has a p95 of at most 3 seconds.
- Failed or throttled requests are at most 1%.
- Run once against the public catalog and once against the authenticated customer catalog if both visitor types are in scope.

These numbers make the requirement measurable; they are proposed targets, not a stakeholder-approved clarification or a completed staging result. The catalog refresh rate is set to 20 seconds and the anonymous catalog throttle is 2,400 requests per minute to accommodate this workload when requests share a test IP.

## Run against staging

Start with `backend/scripts/catalog_load.py`. It starts all virtual users together and prints p50, p95, maximum latency, failures, and pass/fail. Only use a staging environment whose operator has approved load testing. Do not target production.

From `backend/` in PowerShell:

```powershell
python scripts/catalog_load.py --url https://staging.example.edu/api/catalog/ --concurrency 500 --duration 900 --think-time 20
```

For the authenticated endpoint, provide a dedicated staging test account's short-lived access token in `MEDIFIND_LOAD_TOKEN`; the script does not print it:

```powershell
$env:MEDIFIND_LOAD_TOKEN = '<short-lived staging token>'
python scripts/catalog_load.py --url https://staging.example.edu/api/customer/catalog/ --concurrency 500 --duration 900 --think-time 20
Remove-Item Env:MEDIFIND_LOAD_TOKEN
```

Record the staging build, database size, hosting tier, test location, p50/p95/max, request count, and failure rate with the result. A local run is useful for smoke checking only; it does not establish the staging acceptance result.

## Network baseline

NFR-04's “within three seconds” result target should be assessed at the client with a recorded connection baseline. For a repeatable baseline, use a wired client with at least 100 Mbps available bandwidth, round-trip latency at or below 50 ms to staging, and no packet loss during the run. Record measured throughput, RTT, packet loss, test region, and the exact build. If stakeholders select a different deployment/network condition, revise this target before declaring acceptance.
