import frappe


def get_permission_query_conditions(user):
    """Return a row-level SQL filter for Business Trip Request list views.

    Frappe calls this function automatically on every list/report query for
    this DocType.  Returning an empty string means "no extra filter" — Frappe
    then enforces access purely through the standard Role Permission Manager
    (Setup → Role Permissions Manager).

    Role matrix (intentional design, agreed with client 2026-06):
    ┌─────────────────┬───────────────────────────────────────────────────────┐
    │ Role            │ Rows visible                                          │
    ├─────────────────┼───────────────────────────────────────────────────────┤
    │ Administrator   │ All (no extra filter; Frappe grants full access)      │
    │ System Manager  │ All (same unrestricted list access as Administrator)  │
    │ Employee        │ Own documents only (owner = current user)             │
    │ Expense Approver│ Docs where expense_approver = current user,           │
    │                 │ excluding Draft state                                 │
    │ Travel Manager  │ Own documents  +  any doc in "Approved by HOD" or    │
    │                 │ "Booking Completed" state (regardless of owner)       │
    │ Other roles     │ No row-level filter added here — access is governed   │
    │                 │ entirely by the Role Permission Manager.              │
    └─────────────────┴───────────────────────────────────────────────────────┘

    Why not return "1=0" (deny-all) for unknown roles?
    Returning deny-all would silently empty the list for any role that is not
    handled above, even when Role Permission Manager grants read. Leave the
    fallback empty so DocPerm remains the source of truth for other roles.
    """
    if not user:
        user = frappe.session.user

    # Administrator bypasses all row-level filters; Frappe grants full access.
    if user == "Administrator":
        return ""

    roles = frappe.get_roles(user)

    # System Manager: unrestricted list access (same as Administrator), even if
    # the user also has Employee / Expense Approver / Travel Manager.
    if "System Manager" in roles:
        return ""

    is_approver = "Expense Approver" in roles
    is_employee = "Employee" in roles
    is_travel_manager = "Travel Manager" in roles

    user_escaped = frappe.db.escape(user)

    conditions = []

    # Employee / Travel Manager: always see their own documents.
    if is_employee or is_travel_manager:
        conditions.append(f"`tabBusiness Trip Request`.owner = {user_escaped}")

    # Expense Approver: see docs assigned to them, excluding Draft state.
    if is_approver:
        conditions.append(
            f"(`tabBusiness Trip Request`.expense_approver = {user_escaped} "
            f"AND `tabBusiness Trip Request`.workflow_state NOT IN (\"Draft\"))"
        )

    # Travel Manager: also see all docs in actionable states (not just own).
    if is_travel_manager:
        conditions.append(
            "`tabBusiness Trip Request`.workflow_state IN (\"Approved by HOD\", \"Booking Completed\")"
        )

    if conditions:
        return "(" + " OR ".join(conditions) + ")"

    # No BTR-specific role matched.  Return empty string so Frappe falls back
    # to the Role Permission Manager — intentional, see docstring above.
    return ""