export function isValidHistoryDate(value) {
  if (typeof value !== "string" || !/^(?!0000)\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function validateEmployeeJobHistoryInput(input, employee = {}, { allowLegacy = false } = {}) {
  const hiredate = employee.hiredate || employee.service_date;
  const sepdate = employee.sepdate || employee.separation_date;
  const effectiveDate =
    typeof input?.effectiveDate === "string" ? input.effectiveDate.trim() : "";
  const jobCode =
    typeof input?.jobCode === "string" ? input.jobCode.trim() : "";
  const departmentCode =
    typeof input?.departmentCode === "string" ? input.departmentCode.trim() : "";
  const action =
    typeof input?.action === "string" ? input.action.trim().toLowerCase() : "";
  const salaryText =
    typeof input?.salary === "string"
      ? input.salary.trim()
      : typeof input?.salary === "number"
        ? String(input.salary)
        : "";
  const errors = {};

  if (!isValidHistoryDate(effectiveDate)) {
    errors.effectiveDate = "Enter a valid effective date.";
  } else if (hiredate && effectiveDate < hiredate) {
    errors.effectiveDate = "Effective date cannot be before the service date.";
  } else if (sepdate && effectiveDate >= sepdate) {
    errors.effectiveDate = "Effective date must be before the separation date.";
  }
  if (!jobCode) {
    errors.jobCode = "Choose a job.";
  } else if (jobCode.length > 20) {
    errors.jobCode = "Job code must be 20 characters or fewer.";
  }
  if (!departmentCode) {
    errors.departmentCode = "Choose a department.";
  } else if (departmentCode.length > 20) {
    errors.departmentCode = "Department code must be 20 characters or fewer.";
  }
  if (!["promotion", "transfer", "initial", "salary"].includes(action) && !(allowLegacy && action === "legacy")) {
    errors.action = "Choose promotion, transfer, initial, or salary change.";
  }
  if (!/^\d{1,8}(?:\.\d{1,2})?$/.test(salaryText)) {
    errors.salary = "Enter a salary from 0 to 99,999,999.99 with at most two decimal places.";
  }

  if (Object.keys(errors).length > 0) return { errors };

  return {
    value: {
      effectiveDate,
      jobCode,
      departmentCode: departmentCode || null,
      action,
      salary: salaryText,
    },
  };
}
