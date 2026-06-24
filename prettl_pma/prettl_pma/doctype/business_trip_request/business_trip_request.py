# Copyright (c) 2026, GirmanTech and contributors
# For license information, please see license.txt

import frappe
from frappe.model.document import Document
from frappe.utils import cint, escape_html, get_url, get_url_to_form
from frappe.utils.file_manager import get_file

from prettl_pma.utils.safe_urls import is_safe_attachment_url

MAX_BOOKING_EMAIL_ATTACHMENTS = 4
MAX_BOOKING_ATTACHMENT_SIZE_BYTES = 5 * 1024 * 1024  # 5 MB

BOOKING_ATTACHMENT_FIELDS = (
	("hotel_booking_attachment", "Hotel Booking"),
	("flight_1_booking_attachment", "Flight 1 Booking"),
	("flight_2_booking_attachment", "Flight 2 Booking"),
	("rent_car_booking_attachment", "Rent Car Booking"),
)

BTR_ATTACHMENT_FIELDS = (
	"hotel_attachment",
	"flight_attachment",
	"flight_2_attachment",
	"rent_car_attachment",
	"passport",
	"personal_id",
	"license",
	"hotel_booking_attachment",
	"flight_1_booking_attachment",
	"flight_2_booking_attachment",
	"rent_car_booking_attachment",
)

COMPANION_ATTACHMENT_FIELDS = ("passport", "personal_id", "license")


def send_booking_completed_email(docname):
	"""Background job entry point for booking completion email delivery."""
	try:
		doc = frappe.get_doc("Business Trip Request", docname)
		if doc.docstatus != 1 or doc.workflow_state != "Booking Completed":
			return
		doc._deliver_booking_completed_email()
	except Exception:
		frappe.log_error(
			title="BTR Booking Completed Email",
			message=frappe.get_traceback(),
		)
		raise


class BusinessTripRequest(Document):
	def validate(self):
		self._validate_employee_contact_fields()
		self._validate_visa_ack_on_hod_submit()
		self._validate_attachment_urls()

	def _validate_attachment_urls(self):
		site_url = get_url()
		invalid_fields = []

		for fieldname in BTR_ATTACHMENT_FIELDS:
			value = getattr(self, fieldname, None)
			if value and not is_safe_attachment_url(value, site_url=site_url):
				invalid_fields.append(fieldname.replace("_", " "))

		for row in self.get("additional_travelers") or []:
			for fieldname in COMPANION_ATTACHMENT_FIELDS:
				value = row.get(fieldname)
				if value and not is_safe_attachment_url(value, site_url=site_url):
					invalid_fields.append(f"companion {fieldname.replace('_', ' ')}")

		if invalid_fields:
			invalid_list = ", ".join(invalid_fields)
			frappe.throw(f"Invalid or unsupported attachment URL in: {invalid_list}.")

	def before_submit(self):
		if self.workflow_state == "Booking Completed":
			self._validate_booking_completion_ready()

	def on_submit(self):
		if self.workflow_state == "Booking Completed":
			self._queue_booking_completed_email()

	def _validate_booking_completion_ready(self):
		if not self.email:
			frappe.throw(
				"Employee email is missing. Please set it before marking Booking Completed."
			)
		self._validate_booking_done_on_submit()

	def _validate_visa_ack_on_hod_submit(self):
		if self.workflow_state != "Pending HOD Approval":
			return

		previous_doc = self.get_doc_before_save()
		previous_state = previous_doc.workflow_state if previous_doc else None
		if previous_state not in (None, "Draft"):
			return

		if not cint(self.visa_rules_ack):
			frappe.throw("Please confirm visa rules before submitting for HOD approval.")

	def _validate_employee_contact_fields(self):
		if not self.employee:
			return

		missing = []
		if not self.email:
			missing.append("Employee email")
		if not self.expense_approver:
			missing.append("Expense Approver")

		if missing:
			missing_list = ", ".join(missing)
			frappe.throw(
				f"Missing required employee details: {missing_list}. Please update the Employee record before saving."
			)

	def _validate_booking_done_on_submit(self):
		missing = []
		checks = [
			("hotel_required", "hotel_booking_done", "Hotel"),
			("flight_required", "flight_1_booking_done", "Flight 1"),
			("flight_2_required", "flight_2_booking_done", "Flight 2"),
			("rent_car_required", "rent_car_booking_done", "Rent Car"),
		]

		for required_field, done_field, label in checks:
			required = self._is_yes(getattr(self, required_field, None))
			done = self._is_yes(getattr(self, done_field, None))
			if required != done:
				missing.append(label)

		if missing:
			missing_list = ", ".join(missing)
			frappe.throw(
				f"Cannot mark Booking Completed. First complete booking for (Buchung kann nicht als abgeschlossen markiert werden. Erste abgeschlossene Buchung für): {missing_list}."
			)

	def _queue_booking_completed_email(self):
		frappe.enqueue(
			"prettl_pma.prettl_pma.doctype.business_trip_request.business_trip_request.send_booking_completed_email",
			queue="short",
			docname=self.name,
			job_id=f"btr-booking-email-{self.name}",
			deduplicate=True,
		)

	def _deliver_booking_completed_email(self):
		subject = f"Booking completed for {self.name}"
		attachments, skipped = self._collect_booking_attachments()
		message = self._build_booking_completed_email_message(skipped)
		total_bytes = sum(len(item["fcontent"]) for item in attachments)

		frappe.sendmail(
			recipients=[self.email],
			subject=subject,
			message=message,
			attachments=attachments,
		)

		frappe.logger("prettl_pma.booking_email").info(
			"BTR booking email sent for %s: attached=%s skipped=%s total_bytes=%s",
			self.name,
			len(attachments),
			len(skipped),
			total_bytes,
		)

	def _build_booking_completed_email_message(self, skipped):
		link = get_url_to_form("Business Trip Request", self.name)
		message = (
			"Hello,<br><br>"
			"Your travel booking has been completed.<br><br>"
			f"Request: {escape_html(self.name or '')}<br>"
			f"Employee: {escape_html(self.employee or '')}<br>"
			f"Purpose: {escape_html(self.purpose_of_travel or '-')}<br>"
			f"Travel Dates: {escape_html(str(self.departure_date or ''))}"
			f" -&gt; {escape_html(str(self.arrival_date or ''))}<br>"
			f"Open request: <a href=\"{link}\">{escape_html(link)}</a>"
		)

		if skipped:
			message += (
				"<br><br>"
				"The following booking files were not attached to this email "
				"because they were unavailable, too large, or exceeded the attachment limit. "
				"Please download them from the links below or open the request:<br><ul>"
			)
			for item in skipped:
				file_url = item["file_url"] or ""
				safe_label = escape_html(item.get("label") or "")
				reason = escape_html(self._format_skip_reason(item))
				# Re-validate the stored URL before embedding it as an href.
				if is_safe_attachment_url(file_url):
					file_link = get_url(file_url)
					message += (
						f"<li>{safe_label}: "
						f"<a href=\"{file_link}\">{escape_html(file_link)}</a>"
						f" ({reason})</li>"
					)
				else:
					message += f"<li>{safe_label}: (file link unavailable) ({reason})</li>"
			message += "</ul>"

		message += "<br><br>Thanks"
		return message

	def _collect_booking_attachments(self):
		attachments = []
		skipped = []

		for fieldname, label in BOOKING_ATTACHMENT_FIELDS:
			file_url = getattr(self, fieldname, None)
			if not file_url:
				continue

			if len(attachments) >= MAX_BOOKING_EMAIL_ATTACHMENTS:
				skipped.append(
					{
						"label": label,
						"file_url": file_url,
						"reason": "attachment_limit",
					}
				)
				continue

			try:
				fname, fcontent = get_file(file_url)
			except Exception:
				frappe.log_error(
					title="BTR Booking Completed Email",
					message=f"Failed to attach {label} file: {file_url}",
				)
				skipped.append(
					{
						"label": label,
						"file_url": file_url,
						"reason": "load_failed",
					}
				)
				continue

			if not fname or not fcontent:
				skipped.append(
					{
						"label": label,
						"file_url": file_url,
						"reason": "empty_file",
					}
				)
				continue

			file_size = len(fcontent)
			if file_size > MAX_BOOKING_ATTACHMENT_SIZE_BYTES:
				skipped.append(
					{
						"label": label,
						"file_url": file_url,
						"reason": "too_large",
						"size": file_size,
					}
				)
				continue

			attachments.append({"fname": fname, "fcontent": fcontent})

		return attachments, skipped

	@staticmethod
	def _format_skip_reason(item):
		reason = item.get("reason")
		if reason == "too_large":
			size_mb = item.get("size", 0) / (1024 * 1024)
			limit_mb = MAX_BOOKING_ATTACHMENT_SIZE_BYTES / (1024 * 1024)
			return f"file too large ({size_mb:.1f} MB; limit {limit_mb:.0f} MB)"
		if reason == "attachment_limit":
			return "attachment limit reached"
		if reason == "load_failed":
			return "file could not be loaded"
		if reason == "empty_file":
			return "file is empty or missing"
		return "not attached"

	@staticmethod
	def _is_yes(value):
		if value is None:
			return False
		if isinstance(value, (int, float)):
			return bool(value)
		value = str(value).strip().lower()
		return value.startswith("yes") or value in {"1", "true"}
