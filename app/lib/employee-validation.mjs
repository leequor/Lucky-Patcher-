export function validateEmployeeInput(input, { editing = false } = {}) {
  const name =
    typeof input?.name === "string" ? input.name.trim() : "";
  const email =
    typeof input?.email === "string" ? input.email.trim().toLowerCase() : "";
  const role =
    typeof input?.role === "string" ? input.role.trim().toLowerCase() : "";
  const password =
    typeof input?.password === "string" ? input.password : "";

  const errors = {};

  if (!name) {
    errors.name = "Employee name is required.";
  } else if (name.length > 100) {
    errors.name = "Employee name must be 100 characters or fewer.";
  }

  if (!email) {
    errors.email = "Employee email is required.";
  } else if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    errors.email = "Enter a valid email address.";
  }

  if (!["superadmin", "admin", "user"].includes(role)) {
    errors.role = "Choose a valid employee role.";
  }

  if (!editing) {
    if (!password) {
      errors.password = "Password is required.";
    } else if (password.length < 6) {
      errors.password = "Password must be at least 6 characters.";
    }
  }

  if (Object.keys(errors).length > 0) return { errors };

  return {
    value: editing
      ? { name, email, role }
      : { name, email, role, password },
  };
}
