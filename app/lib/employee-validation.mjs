import { isValidHistoryDate } from "./employee-job-history-validation.mjs";

export function validateEmployeeInput(input) {
  const text = (...keys) => {
    const key = keys.find((key) => input?.[key] !== undefined);
    return typeof input?.[key] === "string" ? input[key].trim() : "";
  };
  const empno = text("empno", "employeeNo");
  const firstname = text("firstname", "firstName", "first_name");
  const lastname = text("lastname", "lastName", "last_name");
  const genderInput = text("gender");
  const gender = ({ M: "M", MALE: "M", F: "F", FEMALE: "F", O: "O", OTHER: "O" })[genderInput.toUpperCase()] || "";
  const birthdate = text("birthdate", "birthDate", "birth_date");
  const hiredate = text("hiredate", "hireDate", "serviceDate", "service_date");
  const sepdate = text("sepdate", "separationDate", "separation_date");
  const errors = {};
  const separationKey = ["sepdate", "separationDate", "separation_date"].find((key) => input?.[key] !== undefined);
  if (separationKey !== undefined && input[separationKey] != null && typeof input[separationKey] !== "string") errors.sepdate = "Enter a valid separation date.";
  if (!/^[A-Za-z0-9_-]{1,20}$/.test(empno)) errors.empno = "Use an employee number of 1–20 letters, numbers, underscores or hyphens.";
  if (!firstname || firstname.length > 100) errors.firstname = "Enter a first name of 100 characters or fewer.";
  if (!lastname || lastname.length > 100) errors.lastname = "Enter a last name of 100 characters or fewer.";
  if (!["M", "F", "O"].includes(gender)) errors.gender = "Choose male, female or other.";
  for (const [field, value, required, label] of [["birthdate", birthdate, true, "birth date"], ["hiredate", hiredate, true, "hire date"], ["sepdate", sepdate, false, "separation date"]]) {
    if ((required || value) && !isValidHistoryDate(value)) errors[field] = `Enter a valid ${label}.`;
  }
  if (birthdate && hiredate && birthdate >= hiredate) errors.birthdate = "Birth date must be before the hire date.";
  if (sepdate && hiredate && sepdate < hiredate) errors.sepdate = "Separation date cannot be before the hire date.";
  if (Object.keys(errors).length) return { errors };
  // The whitelist excludes every authentication/role/status/link field.
  return { value: { empno, firstname, lastname, gender, birthdate, hiredate, sepdate: sepdate || null } };
}

export function validateEmployeeSeparation(input) {
  return isValidHistoryDate(input?.separationDate)
    ? { value: input.separationDate }
    : { errors: { separationDate: "Enter a valid separation date." } };
}
