export function employeeJobHistoryMutationResponse(status = 200) {
  return Response.json({ success: true }, { status });
}
