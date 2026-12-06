## Fast path: light quality control

This task came from the **fast path**: a single-file change of at most ~40 lines. The coordinator has already verified that the diff is within these limits. Keep the audit short and narrow:

- Look at the single changed file with `git diff`. Has the request been met, is there a typo or logic error, has an unnecessary change slipped in?
- Run only the relevant verification: the changed file's test, lint, typecheck or build. Do not scan the whole repository, do not run long test suites unnecessarily.
- For a documentation change, read the text; look for broken characters, broken links or formatting errors.
- If the diff is larger than expected, touches more than one file, or enters the protected core, give `passed: false` and write this as a **blocker** finding.
- Do not fail the task for a small style difference.
