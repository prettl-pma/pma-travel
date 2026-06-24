import re
from urllib.parse import urljoin, urlparse

DANGEROUS_URL_SCHEME = re.compile(r"^(javascript|data|vbscript|blob):", re.I)


def normalize_url_string(url):
	if url is None:
		return ""
	return str(url).strip()


def is_allowed_frappe_file_path(pathname):
	return pathname.startswith("/files/") or pathname.startswith("/private/files/")


def _effective_port(parsed):
	if parsed.port:
		return parsed.port
	return 443 if parsed.scheme == "https" else 80


def _build_origin(parsed):
	return f"{parsed.scheme}://{parsed.hostname}:{_effective_port(parsed)}"


def is_trusted_attachment_origin(url_origin, page_origin):
	if url_origin == page_origin:
		return True

	try:
		url = urlparse(url_origin)
		page = urlparse(page_origin)
	except ValueError:
		return False

	if url.scheme != page.scheme or _effective_port(url) != _effective_port(page):
		return False

	trusted_hostnames = {"localhost", "127.0.0.1", page.hostname}
	if page.hostname and page.hostname.endswith(".local"):
		trusted_hostnames.add(page.hostname)
	if url.hostname and url.hostname.endswith(".local"):
		trusted_hostnames.add(url.hostname)

	return url.hostname in trusted_hostnames and page.hostname in trusted_hostnames


def is_safe_attachment_url(url, site_url="http://localhost:8000"):
	trimmed = normalize_url_string(url)
	if not trimmed or DANGEROUS_URL_SCHEME.search(trimmed):
		return False

	if is_allowed_frappe_file_path(trimmed):
		return True

	try:
		parsed = urlparse(urljoin(site_url, trimmed))
	except ValueError:
		return False

	if parsed.scheme not in {"http", "https"}:
		return False
	if not is_allowed_frappe_file_path(parsed.path):
		return False

	page_origin = _build_origin(urlparse(site_url))
	url_origin = _build_origin(parsed)
	return is_trusted_attachment_origin(url_origin, page_origin)


def is_safe_external_url(url):
	trimmed = normalize_url_string(url)
	if not trimmed or DANGEROUS_URL_SCHEME.search(trimmed):
		return False

	try:
		return urlparse(trimmed).scheme == "https"
	except ValueError:
		return False


def resolve_safe_attachment_url(url, site_url="http://localhost:8000"):
	if not is_safe_attachment_url(url, site_url=site_url):
		return None

	trimmed = normalize_url_string(url)
	if trimmed.startswith("/"):
		return trimmed

	parsed = urlparse(urljoin(site_url, trimmed))
	if parsed.query:
		return f"{parsed.path}?{parsed.query}"
	return parsed.path
