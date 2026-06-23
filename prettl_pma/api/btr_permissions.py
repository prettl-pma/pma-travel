import frappe


def get_permission_query_conditions(user):
    if not user:
        user = frappe.session.user

    if user == "Administrator":
        return ""
    roles = frappe.get_roles(user)

    is_approver = "Expense Approver" in roles
    is_employee = "Employee" in roles
    is_travel_manager = "Travel Manager" in roles

    user_escaped = frappe.db.escape(user)

    conditions = []

    # Employee/Travel Manager: always see their own documents
    if is_employee or is_travel_manager:
        conditions.append(f"`tabBusiness Trip Request`.owner = {user_escaped}")

    # Expense Approver: see assigned docs after Draft
    if is_approver:
        conditions.append(
            f"(`tabBusiness Trip Request`.expense_approver = {user_escaped} "
            f"AND `tabBusiness Trip Request`.workflow_state NOT IN (\"Draft\"))"
        )

    # Travel Manager: see others' docs only in specific states
    if is_travel_manager:
        conditions.append( 
            "`tabBusiness Trip Request`.workflow_state IN (\"Approved by HOD\", \"Booking Completed\")"
        )

    if conditions:
        return "(" + " OR ".join(conditions) + ")"

    # Other users: no additional restriction (fall back to Role Permission Manager)
    return "" 