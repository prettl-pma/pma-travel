from frappe.tests import IntegrationTestCase

from prettl_pma.utils.safe_urls import (
	is_safe_attachment_url,
	is_safe_external_url,
	resolve_safe_attachment_url,
)

SITE_URL = "http://pma.local:8001"


class TestSafeUrls(IntegrationTestCase):
	def test_safe_relative_file_urls(self):
		self.assertTrue(is_safe_attachment_url("/files/passport.pdf", site_url=SITE_URL))
		self.assertTrue(is_safe_attachment_url("/private/files/passport.pdf", site_url=SITE_URL))

	def test_rejects_dangerous_attachment_schemes(self):
		for url in (
			"javascript:alert(1)",
			"data:text/html,<script>alert(1)</script>",
			"vbscript:msgbox(1)",
			"blob:https://example.com/123",
		):
			self.assertFalse(is_safe_attachment_url(url, site_url=SITE_URL))

	def test_rejects_external_attachment_domains(self):
		self.assertFalse(
			is_safe_attachment_url("https://evil.com/files/passport.pdf", site_url=SITE_URL)
		)

	def test_allows_trusted_local_dev_origin_alias(self):
		self.assertTrue(
			is_safe_attachment_url(
				"http://localhost:8001/files/policy.pdf",
				site_url=SITE_URL,
			)
		)

	def test_resolve_safe_attachment_url_normalizes_absolute_local_url(self):
		self.assertEqual(
			resolve_safe_attachment_url("http://localhost:8001/files/policy.pdf", site_url=SITE_URL),
			"/files/policy.pdf",
		)

	def test_safe_external_https_urls(self):
		self.assertTrue(is_safe_external_url("https://www.auswaertiges-amt.de/de/ReiseService"))

	def test_rejects_unsafe_external_urls(self):
		self.assertFalse(is_safe_external_url("javascript:alert(1)"))
		self.assertFalse(is_safe_external_url("http://example.com"))
