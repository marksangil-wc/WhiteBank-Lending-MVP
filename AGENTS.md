# Agent rules
- Business rules, permissions, authority limits and maker-checker are enforced in `apps/api`; the UI only mirrors them.
- Money is integer centavos (`bigint` columns, strings in JSON). Never use JS `number` for money; use `decimal.js` for intermediate math.
- Every external service goes through a port in `packages/contracts` and a simulated adapter with an outage/timeout switch.
- Every status change goes through one transition service that writes an `ActivityEvent`.
- Each change ships with Jest tests: happy path, invalid input, unauthorized role.
- Synthetic data only.
