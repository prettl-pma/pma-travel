# Copyright (c) 2026, GirmanTech and Contributors
# See license.txt
#
# Manual QA checklist (client-side; not automated here):
# - Attachment preview blocks javascript:/data: URLs (browser console test)
# - Policy dialog lazy-loads pages; accept unlocks only after full scroll to bottom
# - Attachment previews do not flicker on unchanged form refresh
# - Booking completion email links oversized files instead of attaching them

from unittest.mock import MagicMock, patch

import frappe
from frappe.tests import IntegrationTestCase

from prettl_pma.prettl_pma.doctype.business_trip_request.business_trip_request import (
	MAX_BOOKING_ATTACHMENT_SIZE_BYTES,
	MAX_BOOKING_EMAIL_ATTACHMENTS,
	send_booking_completed_email,
)


class TestBusinessTripRequest(IntegrationTestCase):
	"""
	Mock-based unit tests for BusinessTripRequest server logic.
	No Employee/Company/Fiscal Year fixtures are required or created.
	"""

	def _make_booking_doc(self, **overrides):
		doc = frappe.new_doc("Business Trip Request")
		doc.update(
			{
				"workflow_state": "Booking Completed",
				"email": "employee@example.com",
				"hotel_required": "Yes (Ja)",
				"hotel_booking_done": "Yes (Ja)",
				"flight_required": "No (Nein)",
				"flight_2_required": "No (Nein)",
				"rent_car_required": "No (Nein)",
			}
		)
		doc.update(overrides)
		return doc

	# ------------------------------------------------------------------
	# Booking validation
	# ------------------------------------------------------------------

	def test_booking_validation_passes_when_required_matches_done(self):
		doc = self._make_booking_doc()
		doc._validate_booking_done_on_submit()

	def test_booking_validation_fails_when_required_booking_missing(self):
		doc = self._make_booking_doc(hotel_booking_done="No (Nein)")
		with self.assertRaises(frappe.ValidationError):
			doc._validate_booking_done_on_submit()

	def test_booking_completion_ready_requires_email(self):
		doc = self._make_booking_doc(email=None)
		with self.assertRaises(frappe.ValidationError):
			doc._validate_booking_completion_ready()

	# ------------------------------------------------------------------
	# Submit order: validate-before-email
	# ------------------------------------------------------------------

	def test_before_submit_does_not_queue_email_when_booking_incomplete(self):
		doc = self._make_booking_doc(hotel_booking_done="No (Nein)")
		with patch(
			"prettl_pma.prettl_pma.doctype.business_trip_request.business_trip_request.frappe.enqueue"
		) as mock_enqueue:
			with self.assertRaises(frappe.ValidationError):
				doc.before_submit()
			mock_enqueue.assert_not_called()

	def test_on_submit_queues_booking_email(self):
		doc = self._make_booking_doc()
		doc.name = "BTR-TEST-001"
		with patch(
			"prettl_pma.prettl_pma.doctype.business_trip_request.business_trip_request.frappe.enqueue"
		) as mock_enqueue:
			doc.on_submit()
			mock_enqueue.assert_called_once()
			kwargs = mock_enqueue.call_args.kwargs
			self.assertEqual(kwargs["docname"], "BTR-TEST-001")
			self.assertEqual(kwargs["job_id"], "btr-booking-email-BTR-TEST-001")

	# ------------------------------------------------------------------
	# Attachment collection
	# ------------------------------------------------------------------

	@patch("prettl_pma.prettl_pma.doctype.business_trip_request.business_trip_request.get_file")
	def test_collect_booking_attachments_includes_small_files(self, mock_get_file):
		mock_get_file.return_value = ("hotel.pdf", b"small-file")
		doc = self._make_booking_doc()
		doc.hotel_booking_attachment = "/files/hotel.pdf"

		attachments, skipped = doc._collect_booking_attachments()

		self.assertEqual(len(attachments), 1)
		self.assertEqual(attachments[0]["fname"], "hotel.pdf")
		self.assertEqual(skipped, [])

	@patch("prettl_pma.prettl_pma.doctype.business_trip_request.business_trip_request.get_file")
	def test_collect_booking_attachments_skips_large_files(self, mock_get_file):
		mock_get_file.return_value = (
			"hotel.pdf",
			b"x" * (MAX_BOOKING_ATTACHMENT_SIZE_BYTES + 1),
		)
		doc = self._make_booking_doc()
		doc.hotel_booking_attachment = "/files/hotel.pdf"

		attachments, skipped = doc._collect_booking_attachments()

		self.assertEqual(attachments, [])
		self.assertEqual(len(skipped), 1)
		self.assertEqual(skipped[0]["reason"], "too_large")

	@patch("prettl_pma.prettl_pma.doctype.business_trip_request.business_trip_request.get_file")
	def test_collect_booking_attachments_skips_failed_file_load(self, mock_get_file):
		mock_get_file.side_effect = OSError("missing file")
		doc = self._make_booking_doc()
		doc.hotel_booking_attachment = "/files/missing.pdf"

		attachments, skipped = doc._collect_booking_attachments()

		self.assertEqual(attachments, [])
		self.assertEqual(skipped[0]["reason"], "load_failed")

	@patch("prettl_pma.prettl_pma.doctype.business_trip_request.business_trip_request.get_file")
	def test_collect_booking_attachments_skips_empty_file(self, mock_get_file):
		# get_file returns empty fname/content (e.g. file record exists but
		# the binary is missing on disk).
		mock_get_file.return_value = ("", b"")
		doc = self._make_booking_doc()
		doc.hotel_booking_attachment = "/files/empty.pdf"

		attachments, skipped = doc._collect_booking_attachments()

		self.assertEqual(attachments, [])
		self.assertEqual(len(skipped), 1)
		self.assertEqual(skipped[0]["reason"], "empty_file")

	@patch(
		"prettl_pma.prettl_pma.doctype.business_trip_request.business_trip_request.MAX_BOOKING_EMAIL_ATTACHMENTS",
		1,
	)
	@patch("prettl_pma.prettl_pma.doctype.business_trip_request.business_trip_request.get_file")
	def test_collect_booking_attachments_enforces_count_cap(self, mock_get_file):
		# With the cap patched to 1, the first field is attached and the
		# second is skipped with reason "attachment_limit".
		mock_get_file.return_value = ("booking.pdf", b"small-file")
		doc = self._make_booking_doc()
		doc.hotel_booking_attachment = "/files/hotel.pdf"
		doc.flight_1_booking_attachment = "/files/flight.pdf"

		attachments, skipped = doc._collect_booking_attachments()

		self.assertEqual(len(attachments), 1)
		self.assertEqual(len(skipped), 1)
		self.assertEqual(skipped[0]["reason"], "attachment_limit")
		self.assertEqual(skipped[0]["label"], "Flight 1 Booking")
		self.assertEqual(skipped[0]["file_url"], "/files/flight.pdf")

	# ------------------------------------------------------------------
	# Email message
	# ------------------------------------------------------------------

	def test_booking_email_message_includes_skipped_file_links(self):
		doc = self._make_booking_doc()
		skipped = [
			{
				"label": "Hotel Booking",
				"file_url": "/files/hotel.pdf",
				"reason": "too_large",
				"size": MAX_BOOKING_ATTACHMENT_SIZE_BYTES + 1,
			}
		]
		message = doc._build_booking_completed_email_message(skipped)
		self.assertIn("were not attached to this email", message)
		self.assertIn("Hotel Booking", message)
		self.assertIn("/files/hotel.pdf", message)

	def test_booking_email_message_escapes_html_in_field_values(self):
		doc = self._make_booking_doc(
			purpose_of_travel='<script>alert("xss")</script>',
		)
		doc.employee = "<b>Attacker</b>"
		doc.name = "BTR-<XSS>"
		message = doc._build_booking_completed_email_message([])
		self.assertNotIn("<script>", message)
		self.assertNotIn("<b>Attacker</b>", message)
		self.assertNotIn("BTR-<XSS>", message)
		self.assertIn("&lt;script&gt;", message)
		self.assertIn("&lt;b&gt;Attacker&lt;/b&gt;", message)
		self.assertIn("BTR-&lt;XSS&gt;", message)

	def test_booking_email_message_blocks_unsafe_skipped_file_url(self):
		doc = self._make_booking_doc()
		skipped = [
			{
				"label": "Hotel Booking",
				"file_url": "javascript:alert(1)",
				"reason": "too_large",
				"size": MAX_BOOKING_ATTACHMENT_SIZE_BYTES + 1,
			}
		]
		message = doc._build_booking_completed_email_message(skipped)
		self.assertNotIn("javascript:", message)
		self.assertIn("file link unavailable", message)
		self.assertIn("Hotel Booking", message)

	# ------------------------------------------------------------------
	# Server-side URL validation
	# ------------------------------------------------------------------

	def test_validate_rejects_unsafe_attachment_url(self):
		doc = frappe.new_doc("Business Trip Request")
		doc.passport = "javascript:alert(1)"
		with self.assertRaises(frappe.ValidationError):
			doc._validate_attachment_urls()

	def test_validate_accepts_safe_attachment_url(self):
		doc = frappe.new_doc("Business Trip Request")
		doc.passport = "/files/passport.pdf"
		doc._validate_attachment_urls()

	def test_validate_rejects_unsafe_companion_attachment_url(self):
		# A companion row with a dangerous URL in any attachment field must
		# trigger a ValidationError — the companion branch of
		# _validate_attachment_urls() must be exercised.
		doc = frappe.new_doc("Business Trip Request")
		doc.append(
			"additional_travelers",
			{"passport": "javascript:alert(1)"},
		)
		with self.assertRaises(frappe.ValidationError) as ctx:
			doc._validate_attachment_urls()
		self.assertIn("companion passport", str(ctx.exception))

	def test_validate_accepts_safe_companion_attachment_url(self):
		doc = frappe.new_doc("Business Trip Request")
		doc.append(
			"additional_travelers",
			{
				"passport": "/files/companion_passport.pdf",
				"personal_id": "/files/companion_id.pdf",
				"license": "",
			},
		)
		# Must not raise.
		doc._validate_attachment_urls()

	def test_validate_rejects_unsafe_url_in_any_companion_field(self):
		# Verify that personal_id and license fields in a companion row are
		# also validated, not just passport.
		for field in ("personal_id", "license"):
			doc = frappe.new_doc("Business Trip Request")
			doc.append("additional_travelers", {field: "data:text/html,<h1>pwned</h1>"})
			with self.assertRaises(frappe.ValidationError) as ctx:
				doc._validate_attachment_urls()
			self.assertIn(f"companion {field.replace('_', ' ')}", str(ctx.exception))

	# ------------------------------------------------------------------
	# Visa acknowledgement gate
	# ------------------------------------------------------------------

	def test_visa_ack_not_required_for_non_hod_states(self):
		# Any workflow state other than "Pending HOD Approval" must be a no-op.
		for state in ("Draft", "Approved by HOD", "Booking Completed"):
			doc = frappe.new_doc("Business Trip Request")
			doc.workflow_state = state
			doc.visa_rules_ack = 0
			doc._validate_visa_ack_on_hod_submit()  # must not raise

	def test_visa_ack_required_on_first_hod_submission(self):
		# Transitioning from Draft/None to "Pending HOD Approval" without
		# acknowledging visa rules must be blocked.
		doc = frappe.new_doc("Business Trip Request")
		doc.workflow_state = "Pending HOD Approval"
		doc.visa_rules_ack = 0
		# get_doc_before_save() returns None for an unsaved doc, which the
		# method treats as a Draft→HOD transition.
		with self.assertRaises(frappe.ValidationError):
			doc._validate_visa_ack_on_hod_submit()

	def test_visa_ack_passes_when_acknowledged(self):
		doc = frappe.new_doc("Business Trip Request")
		doc.workflow_state = "Pending HOD Approval"
		doc.visa_rules_ack = 1
		doc._validate_visa_ack_on_hod_submit()  # must not raise

	def test_visa_ack_skipped_when_already_past_hod_state(self):
		# If the previous state was already "Pending HOD Approval" (e.g. a
		# re-save without a state change), the check is bypassed even without
		# acknowledgement.
		doc = frappe.new_doc("Business Trip Request")
		doc.workflow_state = "Pending HOD Approval"
		doc.visa_rules_ack = 0
		prev = frappe.new_doc("Business Trip Request")
		prev.workflow_state = "Pending HOD Approval"
		with patch.object(doc, "get_doc_before_save", return_value=prev):
			doc._validate_visa_ack_on_hod_submit()  # must not raise

	# ------------------------------------------------------------------
	# Employee contact field validation
	# ------------------------------------------------------------------

	def test_employee_contact_fields_no_employee_is_noop(self):
		# Without an employee linked, the check is skipped entirely.
		doc = frappe.new_doc("Business Trip Request")
		doc.employee = None
		doc.email = None
		doc.expense_approver = None
		doc._validate_employee_contact_fields()  # must not raise

	def test_employee_contact_fields_requires_email(self):
		doc = frappe.new_doc("Business Trip Request")
		doc.employee = "EMP-001"
		doc.email = None
		doc.expense_approver = "approver@example.com"
		with self.assertRaises(frappe.ValidationError) as ctx:
			doc._validate_employee_contact_fields()
		self.assertIn("Employee email", str(ctx.exception))

	def test_employee_contact_fields_requires_expense_approver(self):
		doc = frappe.new_doc("Business Trip Request")
		doc.employee = "EMP-001"
		doc.email = "emp@example.com"
		doc.expense_approver = None
		with self.assertRaises(frappe.ValidationError) as ctx:
			doc._validate_employee_contact_fields()
		self.assertIn("Expense Approver", str(ctx.exception))

	def test_employee_contact_fields_reports_all_missing_at_once(self):
		# Both fields missing → both should appear in the single error message.
		doc = frappe.new_doc("Business Trip Request")
		doc.employee = "EMP-001"
		doc.email = None
		doc.expense_approver = None
		with self.assertRaises(frappe.ValidationError) as ctx:
			doc._validate_employee_contact_fields()
		error = str(ctx.exception)
		self.assertIn("Employee email", error)
		self.assertIn("Expense Approver", error)

	def test_employee_contact_fields_passes_when_all_present(self):
		doc = frappe.new_doc("Business Trip Request")
		doc.employee = "EMP-001"
		doc.email = "emp@example.com"
		doc.expense_approver = "approver@example.com"
		doc._validate_employee_contact_fields()  # must not raise

	# ------------------------------------------------------------------
	# Background job guard
	# ------------------------------------------------------------------

	@patch(
		"prettl_pma.prettl_pma.doctype.business_trip_request.business_trip_request.frappe.get_doc"
	)
	def test_send_booking_email_skips_draft_documents(self, mock_get_doc):
		# Use a plain MagicMock so frappe.new_doc (which calls frappe.get_doc
		# internally) does not interfere with the mock configured here.
		doc = MagicMock()
		doc.docstatus = 0
		doc.workflow_state = "Booking Completed"
		mock_get_doc.return_value = doc

		send_booking_completed_email("BTR-DRAFT")
		doc._deliver_booking_completed_email.assert_not_called()

	@patch(
		"prettl_pma.prettl_pma.doctype.business_trip_request.business_trip_request.frappe.get_doc"
	)
	def test_send_booking_email_delivers_submitted_documents(self, mock_get_doc):
		# Use a plain MagicMock so frappe.new_doc (which calls frappe.get_doc
		# internally) does not interfere with the mock configured here.
		doc = MagicMock()
		doc.docstatus = 1
		doc.workflow_state = "Booking Completed"
		mock_get_doc.return_value = doc

		send_booking_completed_email("BTR-SUBMITTED")
		doc._deliver_booking_completed_email.assert_called_once()
