# Verify Cloud workspace results and cleanup separately

## 1. When to use

- Diagnosing queued workspaces, lost results or previews that never open.
- Changing the workspace controller, job runtime or budget admission service.

## 2. Failure

- A canceled job retained a pod after its worker disappeared. Once the unreleased reservation passed its deadline, admission stopped new launches even though the workspace service was reachable.
- A fast command wrote its result and closed the control connection. The controller detached before handling the exit and reported a disconnect even for exit zero.
- A ready workspace can still be building its preview. A successful response for the page can arrive before its extension views load.

## 3. Prevention

- Compare `reserved_until` with the database clock for every unreleased reservation across all deployments sharing the ledger. A single overdue reservation blocks new launches. Check queue age separately. Match the workspace, job, pod and worker identities before accepting termination evidence. A missing resource alone cannot establish that its processes stopped.
- Collect a fast pass and a deliberate nonzero exit. Match each saved log and exit code to the controller state. Resume interrupted collection with the original run ID.
- Open the private preview after its server listens. Wait for content inside a view, navigate to another view and check its content. Cancel the test preview and verify both provider cleanup and reservation release.

## 4. Evidence

- [Budget admission and release](../../services/account-manager/src/workspaces/admission.ts)
- [Admission integration tests](../../services/account-manager/src/workspaces/admission.p1.integration.ts)
- [Result collection tests](../../extensions/cloud-control/src/testing/collection-result.p0.test.ts)
- [Test and preview smoke checks](../../infra/workspace/README.md)
