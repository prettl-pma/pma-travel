# Copyright (c) 2026, GirmanTech and contributors
# For license information, please see license.txt

import frappe
from frappe.model.document import Document
from frappe.utils import cint, get_url_to_form
from frappe.utils.file_manager import get_file


class BusinessTripRequest(Document):
	def validate(self):
		self._validate_employee_contact_fields()
		self._validate_visa_ack_on_hod_submit()

	def before_submit(self):		
		if self.workflow_state == "Booking Completed":
			self._send_booking_completed_email()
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

	def _send_booking_completed_email(self):
		if not self.email:
			frappe.throw("Employee email is missing. Please set it before marking Booking Completed.")

		subject = f"Booking completed for {self.name}"
		link = get_url_to_form("Business Trip Request", self.name)
		message = (
			"Hello,<br><br>"
			"Your travel booking has been completed.<br><br>"
			f"Request: {self.name}<br>"
			f"Employee: {self.employee}<br>"
			f"Purpose: {self.purpose_of_travel or '-'}<br>"
			f"Travel Dates: {self.departure_date} -> {self.arrival_date}<br>"
			f"Open request: <a href=\"{link}\">{link}</a><br><br>"
			"Thanks"
		)

		frappe.sendmail(
			recipients=[self.email],
			subject=subject,
			message=message,
			attachments=self._collect_booking_attachments(),
		)

	def _collect_booking_attachments(self):
		attachments = []
		fields = [
			("hotel_booking_attachment", "Hotel Booking"),
			("flight_1_booking_attachment", "Flight 1 Booking"),
			("flight_2_booking_attachment", "Flight 2 Booking"),
			("rent_car_booking_attachment", "Rent Car Booking"),
		]

		for fieldname, label in fields:
			file_url = getattr(self, fieldname, None)
			if not file_url:
				continue
			try:
				fname, fcontent = get_file(file_url)
			except Exception:
				frappe.log_error(
					f"Failed to attach {label} file: {file_url}",
					"BTR Booking Completed Email",
				)
				continue

			if fname and fcontent:
				attachments.append({"fname": fname, "fcontent": fcontent})

		return attachments

	@staticmethod
	def _is_yes(value):
		if value is None:
			return False
		if isinstance(value, (int, float)):
			return bool(value)
		value = str(value).strip().lower()
		return value.startswith("yes") or value in {"1", "true"}
