export function employeeJobHistoryMutationResponse(status = 200) {
  return Response.json({ success: true }, { status });
}

export function employeeMutationError(error, fallback = "Employee could not be saved.") {
  const messages = {
    "42501": [403, "You do not have permission to make this change."],
    P0002: [404, "Employee or history record was not found."],
    "23505": [409, "This employee or effective date already exists. Restore a deleted record or choose a different date."],
    "23503": [409, "Choose an available employee, job and department. Restore the parent record first."],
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
