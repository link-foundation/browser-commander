---
'browser-commander': patch
---

Repair CI/CD pipeline signals: name hosted-runner acquisition failures in the status gate and rerun unacquired jobs, retry transient link-check answers, clear yanked serde lockfile entries, add a Dependabot cooldown, and match CodeQL dismissals by data-flow set so a re-ordered multi-flow finding does not fail the gate.
