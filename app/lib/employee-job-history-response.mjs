export function employeeJobHistoryMutationResponse(status = 200) {
  return Response.json({ success: true }, { status });
}

export function employeeMutationError(error, fallback = "Employee could not be saved.") {
  // Match only known guard messages; database details can contain private data.
  const relationships = {
    employee_has_job_history: "This employee has nondeleted job history. Open View profile, then Job history, and review the records. Use Delete on those history records only if intended, then retry. Use Separate to end employment while keeping the history active.",
    employee_has_legacy_job_history: "This employee has legacy job history that is not in the current timeline. Ask an administrator to reconcile the linked history before deleting the employee. Use Separate to end employment while preserving that history.",
    employee_has_sales: "This employee has nondeleted sales. Review the linked records in Sales before deleting the employee. Use Separate to end employment while keeping those sales.",
    employee_has_legacy_sales: "This employee has nondeleted legacy sales. Ask an administrator to review those sales before deleting the employee. Use Separate to end employment while keeping those sales.",
    "Employee has nondeleted history or sales.": "This employee has nondeleted job history or sales. Review View profile > Job history and Sales before deleting the employee. Use Separate to end employment while keeping those records.",
    "Employee is unavailable.": "The employee is unavailable. Restore the deleted employee before adding or restoring history.",
    "Restore employee first.": "Restore the deleted employee before restoring this history record.",
    "Job is unavailable.": "The selected job is unavailable. Choose an active job, or ask an administrator to restore that job before saving history.",
    "Department is unavailable.": "The selected department is unavailable. Choose an active department, or ask an administrator to restore that department before saving history.",
  };
  // Compatibility with the previous installed employee guard until migration.
  relationships["Employee has sales."] = relationships.employee_has_sales;
  relationships["Employee has legacy sales."] = relationships.employee_has_legacy_sales;
  if (error?.code === "23503" && Object.hasOwn(relationships, error.message)) {
    return Response.json({ error: relationships[error.message] }, { status: 409 });
  }
  const messages = {
    "42501": [403, "You do not have permission to make this change."],
    P0002: [404, "Employee or history record was not found."],
    "23505": [409, "This employee or effective date already exists. Restore a deleted record or choose a different date."],
    "23503": [409, "This change is blocked by a linked record. Check the related records before retrying."],
    "23514": [422, "Check employment dates, required fields and salary. History must fall within the employment period."],
    "22007": [422, "Enter real dates in YYYY-MM-DD format."],
    "22008": [422, "Enter real dates in YYYY-MM-DD format."],
    "22P02": [422, "Check the submitted employee details."],
    "22003": [422, "Salary must be between 0 and 99,999,999.99."],
    "22001": [422, "An employee field exceeds the installed database's length limit."],
  };
  const [status, message] = messages[error?.code] || [500, fallback];
  return Response.json({ error: message }, { status });
}
