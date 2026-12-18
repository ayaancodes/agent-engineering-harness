# Design references

| Public guidance | Pattern in the core harness | Boundary |
|---|---|---|
| [Abby Sticha on taking agents from idea to production](https://claude.com/resources/articles/how-anthropics-engineers-turn-ideas-into-ai-agents) | Set written acceptance criteria in the task first. Record the human decision only after a passing run and independent review for the exact inputs. | The operator decides when and where to release. |
| [Ethan Dixon and coauthors on context engineering](https://www.anthropic.com/research/effective-context-engineering-for-ai-agents) | Exchange a versioned brief with only the selected task, profile boundaries, and current evidence references. Store decision notes separately from workspace content. | There is no automatic summarization or client conversation access. |
| [Jeremy Hadfield and coauthors on agent evaluations](https://www.anthropic.com/research/demystifying-evals-for-ai-agents) | Store per-check results separately from the derived outcome. Re-run checks after a workspace change and bind reviews to a specific run. | Teams supply their own task-specific checks. |
| [Ken Aizawa on designing tools for agents](https://www.anthropic.com/research/writing-tools-for-agents) | The CLI validates fixed input fields and emits predictable JSON. Commands have a single purpose and reject unknown options. | The tool cannot verify the identity behind a reviewer label. |

The profile, task, and evidence records are intentionally separate. Changing client, task policy, or local evidence storage does not require sharing a global instruction file. The interchange format has no dependency on one provider's internal state.
