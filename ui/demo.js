// Entirely synthetic: this module never invokes an agent, tool, or command.
export const demo = {
  task: 'Local change · example-017',
  fingerprint: 'a48d6b9c72e1104f · synthetic',
  events: [
    { id: 'demo-brief', at: '09:41:00', role: 'operator', label: 'Scope and acceptance recorded', outcome: 'scoped', applicable: true, details: [['Context', 'Synthetic local change: validate a handoff receipt.'], ['Acceptance', 'Reject stale evidence; preserve the original task state.'], ['Boundary', 'Local files only. No messages or releases.']] },
    { id: 'demo-read', at: '09:41:12', role: 'builder', label: 'read · scoped task context', outcome: 'observed', applicable: true, details: [['Illustrative tool', 'read(task brief)'], ['Input scope', 'One task and its acceptance criteria.'], ['Execution', 'Synthetic trace. No tool was called.']] },
    { id: 'demo-change', at: '09:42:03', role: 'builder', label: 'Implementation handed to checks', outcome: 'prepared', applicable: true, details: [['Handoff', 'Candidate and bounded check instructions.'], ['Decision note', 'Bind evidence to the candidate fingerprint.'], ['Execution', 'Synthetic handoff. No agent was dispatched.']] },
    { id: 'demo-check', at: '09:42:21', role: 'check', label: 'validate · candidate checks passed', outcome: 'passed', applicable: true, details: [['Illustrative tool', 'validate(candidate)'], ['Synthetic run', 'run-demo-01'], ['Outcome', '3 of 3 example checks passed.'], ['Execution', 'Synthetic outcome. No command was executed.']] },
    { id: 'demo-review', at: '09:43:09', role: 'review', label: 'Independent review recorded', outcome: 'approved', applicable: true, details: [['Synthetic review', 'review-demo-01'], ['Findings', 'No blocking example findings.'], ['Scope', 'Correctness, requested scope, and input handling.'], ['Authority', 'Illustrative review; not an actual independent assessment.']] },
    { id: 'demo-decision', at: '09:43:35', role: 'decision', label: 'Operator recorded release decision', outcome: 'approved', applicable: true, details: [['Synthetic decision', 'decision-demo-01'], ['Evidence', 'Current run and review refer to the same candidate.'], ['Boundary', 'Recording a decision does not publish or deploy.']] }
  ]
};
