from unittest.mock import patch

import frappe
from frappe.tests import IntegrationTestCase

from prettl_pma.api.btr_permissions import get_permission_query_conditions

_MODULE = "prettl_pma.api.btr_permissions.frappe.get_roles"


def _roles(*roles):
	"""Return a side_effect callable that always yields the given roles list."""
	return lambda _user: list(roles)


class TestBTRPermissions(IntegrationTestCase):
	def test_administrator_has_no_extra_filter(self):
		# Administrator shortcut bypasses role lookup entirely.
		self.assertEqual(get_permission_query_conditions("Administrator"), "")

	def test_employee_condition_includes_owner_filter(self):
		with patch(_MODULE, side_effect=_roles("Employee")):
			conditions = get_permission_query_conditions("emp@example.com")
		self.assertIn("`tabBusiness Trip Request`.owner =", conditions)
		self.assertIn("emp@example.com", conditions)

	def test_expense_approver_condition_excludes_draft(self):
		with patch(_MODULE, side_effect=_roles("Expense Approver")):
			conditions = get_permission_query_conditions("approver@example.com")
		self.assertIn("`tabBusiness Trip Request`.expense_approver =", conditions)
		self.assertIn('workflow_state NOT IN ("Draft")', conditions)

	def test_travel_manager_condition_includes_approved_states(self):
		with patch(_MODULE, side_effect=_roles("Travel Manager")):
			conditions = get_permission_query_conditions("tm@example.com")
		self.assertIn("`tabBusiness Trip Request`.owner =", conditions)
		self.assertIn('"Approved by HOD"', conditions)
		self.assertIn('"Booking Completed"', conditions)

	def test_user_without_travel_role_has_permissive_fallback(self):
		# A user whose roles include no BTR-specific role (e.g. System Manager
		# or an empty role list) must receive an empty string so Frappe falls
		# back to the Role Permission Manager.  Both "has other roles" and
		# "has no roles at all" collapse to the same empty-conditions path.
		with patch(_MODULE, side_effect=_roles("System Manager")):
			self.assertEqual(get_permission_query_conditions("admin@example.com"), "")
		with patch(_MODULE, side_effect=_roles()):
			self.assertEqual(get_permission_query_conditions("norole@example.com"), "")

	def test_combined_roles_use_or_conditions(self):
		with patch(_MODULE, side_effect=_roles("Employee", "Expense Approver")):
			conditions = get_permission_query_conditions("dual@example.com")
		self.assertIn(" OR ", conditions)
		self.assertIn("`tabBusiness Trip Request`.owner =", conditions)
		self.assertIn("`tabBusiness Trip Request`.expense_approver =", conditions)

	def test_travel_manager_sees_all_approved_and_completed_regardless_of_owner(self):
		with patch(_MODULE, side_effect=_roles("Travel Manager")):
			conditions = get_permission_query_conditions("tm@example.com")
		# Both own-doc condition and all-approved-states condition must be present.
		self.assertIn("`tabBusiness Trip Request`.owner =", conditions)
		self.assertIn(
			'workflow_state IN ("Approved by HOD", "Booking Completed")', conditions
		)
