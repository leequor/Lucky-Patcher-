import { ALL_RIGHT_CODES, MODULE_KEYS, canonicalRight, canManageTarget } from "./rights-registry.mjs";
import { businessDate } from "./business-time.mjs";

export const ACCOUNT_STATUSES = ["pending", "active", "blocked", "disapproved", "deleted", "separated"];
export const USER_FIELDS = "id,name,email,role,account_status,created_at,is_deleted,separation_date,access_version,approved_at,password_setup_required,empno";
export const isUserId = (id) => typeof id === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);
const isObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);

export function validateRegistrationInput(input) {
  if (!isObject(input) || Object.keys(input).some((key) => !["firstName", "lastName", "email"].includes(key))) return { error: "Submit first name, last name and email only." };
  for (const key of ["firstName", "lastName"]) {
    if (typeof input[key] !== "string" || !input[key].trim() || input[key].trim().length > 50 || /[\u0000-\u001f\u007f]/.test(input[key])) return { error: "Enter first and last names of 1–50 characters each." };
  }
  if (typeof input.email !== "string" || input.email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input.email.trim())) return { error: "Enter a valid email address." };
  const firstName = input.firstName.trim(), lastName = input.lastName.trim();
  const name = `${firstName} ${lastName}`;
  if (name.length > 100) return { error: "Keep your combined first and last name within 100 characters, including the space." };
  return { value: { firstName, lastName, name, email: input.email.trim().toLowerCase() } };
}

export function validateUserInput(input, { creating = false } = {}) {
  if (!isObject(input)) return { error: "Submit a user object." };
  const allowed = creating
    ? ["name", "email", "role", "rights", "modules"]
    : ["name", "email", "role", "account_status", "rights", "modules", "empno", "expectedVersion"];
  if (Object.keys(input).some((key) => !allowed.includes(key))) return { error: "Unsupported user field." };
  const value = {};
  if (creating || Object.hasOwn(input, "name")) {
    if (typeof input.name !== "string" || !input.name.trim() || input.name.trim().length > 100 || /[\u0000-\u001f\u007f]/.test(input.name)) {
      return { error: "Enter a name of 1–100 characters." };
    }
    value.name = input.name.trim();
  }
  if (creating) {
    if (typeof input.email !== "string" || input.email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input.email.trim())) return { error: "Enter a valid email address." };
    value.email = input.email.trim().toLowerCase();
  } else if (!Number.isSafeInteger(input.expectedVersion) || input.expectedVersion < 0) {
    return { error: "Reload this user before editing." };
  } else value.expectedVersion = input.expectedVersion;
  for (const [field, options] of [["role", ["user", "admin", "superadmin"]], ["account_status", ACCOUNT_STATUSES]]) {
    if (Object.hasOwn(input, field)) {
      if (!options.includes(input[field])) return { error: `Choose a valid ${field.replace("_", " ")}.` };
      value[field] = input[field];
    } else if (creating) value[field] = field === "role" ? "user" : "pending";
  }
  if (creating && Object.hasOwn(input, "account_status")) return { error: "New accounts always start pending." };
  if (!creating && Object.hasOwn(input, "email")) {
    if (typeof input.email !== "string" || input.email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input.email.trim())) return { error: "Enter a valid email address." };
    value.email = input.email.trim().toLowerCase();
  }
  if (!creating && Object.hasOwn(input, "empno")) {
    if (input.empno !== null && (typeof input.empno !== "string" || input.empno.length > 50 || !/^[A-Za-z0-9._-]+$/.test(input.empno))) return { error: "Enter a valid employee number or leave it blank." };
    value.empno = input.empno || null;
  }
  if (Object.hasOwn(input, "rights") !== Object.hasOwn(input, "modules")) return { error: "Save rights and module switches together." };
  if (Object.hasOwn(input, "rights")) {
    if (!Array.isArray(input.rights) || input.rights.length > ALL_RIGHT_CODES.length || input.rights.some((code) => typeof code !== "string" || !ALL_RIGHT_CODES.includes(canonicalRight(code)))) return { error: "Choose valid rights from the registry." };
    if (!isObject(input.modules) || Object.keys(input.modules).length !== MODULE_KEYS.length || MODULE_KEYS.some((key) => typeof input.modules[key] !== "boolean") || Object.keys(input.modules).some((key) => !MODULE_KEYS.includes(key))) return { error: "Provide all five module switches as booleans." };
    value.rights = [...new Set(input.rights.map(canonicalRight))];
    value.modules = { ...input.modules };
  }
  if (!creating && Object.keys(value).length === 1) return { error: "Choose a change to save." };
  return { value };
}

export function validateUserChange(actor, target, change) {
  if (!canManageTarget(actor, target)) return "You cannot change this account.";
  if (actor.role !== "superadmin" && change.role && change.role !== target.role) return "Only a superadmin can assign roles.";
  if (change.account_status && change.account_status !== target.account_status && ["pending", "disapproved"].includes(target.account_status)) return "Use the superadmin approval or disapproval action for registrations.";
  if (change.account_status === "active" && target.password_setup_required) return "Complete the approved one-time password setup before activation.";
  if (change.account_status === "disapproved" && actor.role !== "superadmin") return "Only a superadmin can disapprove registrations.";
  if (actor.id === target.id && ((change.role && change.role !== target.role) || (change.account_status && change.account_status !== "active"))) return "You cannot demote or disable your own account.";
  if (change.account_status === "active" && (target.is_deleted || target.separation_date && target.separation_date <= businessDate())) return "Restore the employee record or end the separation before activating this account.";
  return null;
}

export function parseUserListParams(params) {
  if ([...params.keys()].some((key) => !["search", "status", "page", "pageSize"].includes(key))) return { error: "Unsupported user filter." };
  const search = (params.get("search") || "").trim();
  const status = params.get("status") || "all";
  const pageText = params.get("page") || "1";
  const sizeText = params.get("pageSize") || "25";
  if (search.length > 100 || /[\u0000-\u001f\u007f]/.test(search)) return { error: "Search must contain 100 characters or fewer." };
  if (!["all", ...ACCOUNT_STATUSES].includes(status)) return { error: "Choose a valid status." };
  if (!/^[1-9]\d*$/.test(pageText) || !/^[1-9]\d*$/.test(sizeText)) return { error: "Choose a valid page." };
  const page = Number(pageText), pageSize = Number(sizeText);
  if (!Number.isSafeInteger(page) || page > 100000 || ![10, 25, 50].includes(pageSize)) return { error: "Choose a supported page and page size (10, 25 or 50)." };
  return { value: { search, status, page, pageSize } };
}
