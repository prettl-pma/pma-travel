// Copyright (c) 2026, GirmanTech and contributors
// For license information, please see license.txt

/* global pdfjsLib */

const PDFJS_URL = "/assets/prettl_pma/js/pdfjs/pdf.js";
const PDFJS_WORKER_URL = "/assets/prettl_pma/js/pdfjs/pdf.worker.js";
const SETTINGS_DOCTYPE = "Travel Policy Settings";
const VISA_SETTINGS_DOCTYPE = "Travel Visa Settings";

frappe.ui.form.on("Business Trip Request", {
	onload: async function (frm) {
		await ensure_visa_ack_description(frm);
		// Enforce policy acceptance when the form first loads.
		await ensure_policy_gate(frm);
	},
	refresh: function (frm) {
		ensure_visa_ack_description(frm);
		render_companions_preview(frm);
		// Keep the details section hidden until the policy is accepted.
		toggle_details_section(frm);
		if (frm.is_new() && !frm.doc.policy_accepted) {
			ensure_policy_gate(frm);
		}
		render_all_attachment_previews(frm);
	},
	hotel_attachment: function (frm) {
		render_attachment_preview(frm, "hotel_attachment", "hotel_attachment_preview");
	},
	flight_attachment: function (frm) {
		render_attachment_preview(frm, "flight_attachment", "flight_attachment_preview");
	},
    flight_2_attachment: function (frm) {
		render_attachment_preview(frm, "flight_2_attachment", "flight_2_attachment_preview");
	},
	rent_car_attachment: function (frm) {
		render_attachment_preview(frm, "rent_car_attachment", "rent_car_attachment_preview");
	},
    passport: function (frm) {
		render_attachment_preview(frm, "passport", "passport_preview");
	},
    personal_id: function (frm) {
		render_attachment_preview(frm, "personal_id", "personal_id_preview");
	},
    license: function (frm) {
		render_attachment_preview(frm, "license", "license_preview");
	},
	hotel_booking_attachment: function (frm) {
		render_attachment_preview(frm, "hotel_booking_attachment", "hotel_booking_attachment_preview");
	},
	flight_1_booking_attachment: function (frm) {
		render_attachment_preview(frm, "flight_1_booking_attachment", "flight_1_booking_attachment_preview");
	},
	flight_2_booking_attachment: function (frm) {
		render_attachment_preview(frm, "flight_2_booking_attachment", "flight_2_booking_attachment_preview");
	},
	rent_car_booking_attachment: function (frm) {
		render_attachment_preview(frm, "rent_car_booking_attachment", "rent_car_booking_attachment_preview");
	},
});

async function ensure_policy_gate(frm) {
	// Skip the dialog for existing or already accepted documents.
	if (!frm.is_new() || frm.doc.policy_accepted) {
		toggle_details_section(frm);
		return;
	}
	// Prevent opening multiple dialogs at the same time.
	if (frm.__policy_dialog_open) {
		return;
	}

	try {
		frm.__policy_dialog_open = true;
		// Load PDF.js and policy URLs before opening the dialog.
		await load_pdfjs();
		const policy_urls = await fetch_policy_urls();
		await open_policy_dialog(frm, policy_urls);
	} catch (err) {
		frm.__policy_dialog_open = false;
		show_policy_error("Unable to load policy", err);
	}
}

function toggle_details_section(frm) {
	const show = !!frm.doc.policy_accepted;
	frm.toggle_display("details_section", show);
}

async function load_pdfjs() {
	if (window.pdfjsLib) {
		return;
	}
	// Load PDF.js only once and configure its worker.
	await frappe.require([PDFJS_URL]);
	if (!window.pdfjsLib) {
		throw new Error("PDF.js failed to load. Check asset path.");
	}
	window.pdfjsLib.GlobalWorkerOptions.workerSrc = PDFJS_WORKER_URL;
}

async function fetch_policy_urls() {
	// Pull the configured policy PDFs from settings.
	const res = await frappe.call({
		method: "frappe.client.get_value",
		args: {
			doctype: SETTINGS_DOCTYPE,
			fieldname: ["policy_pdf_en", "policy_pdf_de"],
		},
	});

	if (!res || !res.message) {
		throw new Error("Travel Policy Settings not found or not accessible.");
	}

	return {
		EN: res.message.policy_pdf_en,
		DE: res.message.policy_pdf_de,
	};
}

async function ensure_visa_ack_description(frm) {
	try {
		const visa_url = await fetch_visa_regulations_url();
		set_visa_ack_description(frm, visa_url);
	} catch (err) {
		set_visa_ack_description(frm, null);
	}
}

async function fetch_visa_regulations_url() {
	const res = await frappe.call({
		method: "frappe.client.get_value",
		args: {
			doctype: VISA_SETTINGS_DOCTYPE,
			fieldname: ["visa_regulations_url"],
		},
	});

	if (!res || !res.message) {
		throw new Error("Travel Visa Settings not found or not accessible.");
	}

	return res.message.visa_regulations_url;
}

function set_visa_ack_description(frm, visa_url) {
	if (!visa_url) {
		frm.set_df_property("visa_rules_ack", "description", "Visa regulations:");
		return;
	}

	const link = document.createElement("a");
	link.href = visa_url;
	link.target = "_blank";
	link.rel = "noopener noreferrer";
	link.textContent = "Visit Auswaertiges Amt";

	const wrapper = document.createElement("span");
	wrapper.append("Visa regulations: ");
	wrapper.appendChild(link);
	frm.set_df_property("visa_rules_ack", "description", wrapper.innerHTML);
}

async function open_policy_dialog(frm, policy_urls) {
	// Build the dialog UI with language, viewer, and accept checkbox.
	const d = new frappe.ui.Dialog({
		title: "Travel Policy (Reiserichtlinie)",
		fields: [
			{
				fieldname: "policy_hint",
				fieldtype: "HTML",
			},
			{
				fieldname: "lang",
				fieldtype: "Select",
				label: "Language (Sprache)",
				options: "EN\nDE",
				default: frm.doc.policy_language || "EN",
			},
			{ fieldname: "viewer", fieldtype: "HTML" },
			{
				fieldname: "accept",
				fieldtype: "Check",
				label: "I accept the policy (Ich akzeptiere die Richtlinie)",
				hidden: 1,
			},
		],
		primary_action_label: "Accept (Bestätigen)",
		primary_action: function () {
			// Only allow accept after the checkbox is enabled and checked.
			if (!d.get_value("accept")) {
				frappe.msgprint("Please scroll and accept the policy to continue.");
				return;
			}
			frm.set_value("policy_language", d.get_value("lang"));
			frm.set_value("policy_accepted", 1);
			frm.set_value("policy_accepted_on", frappe.datetime.now_datetime());
			allow_dialog_close(d, true);
			d.hide();
			frm.__policy_dialog_open = false;
			toggle_details_section(frm);
		},
		secondary_action_label: "Decline (Ablehnen)",
		secondary_action: function () {
			// On decline, close and route back to list.
			allow_dialog_close(d, true);
			d.hide();
			frm.__policy_dialog_open = false;
			frappe.set_route("List", "Business Trip Request");
		},
	});

	// Lock closing and show the dialog before filling content.
	allow_dialog_close(d, false);
	d.show();
	set_dialog_width(d);
	set_dialog_spacing(d);
	set_policy_hint(d);
	initialize_dialog_controls(d);
	bind_language_change(d, policy_urls, frm);

	const initial_lang = pick_available_lang(policy_urls, d.get_value("lang"));
	if (!initial_lang) {
		show_missing_policy(d, null);
		return;
	}
	if (initial_lang !== d.get_value("lang")) {
		d.set_value("lang", initial_lang);
		frm.set_value("policy_language", initial_lang);
	}
	// Render the first PDF immediately.
	set_loading_message(d);
	await render_policy_for_lang(d, policy_urls, initial_lang);

	d.$wrapper.on("hidden.bs.modal", () => {
		frm.__policy_dialog_open = false;
	});
}

function initialize_dialog_controls(d) {
	// Start with accept disabled; it is enabled after scrolling.
	const primary_btn = d.get_primary_btn();
	primary_btn.prop("disabled", true);
	bind_accept_change(d);
}

function bind_language_change(d, policy_urls, frm) {
	const lang_field = d.fields_dict.lang;
	if (!lang_field || !lang_field.$input) {
		return;
	}
	lang_field.$input.on("change", async () => {
		const lang = d.get_value("lang");
		frm.set_value("policy_language", lang);
		// Reset acceptance whenever language changes.
		reset_acceptance_gate(d);
		if (!policy_urls[lang]) {
			show_missing_policy(d, lang);
			return;
		}
		set_loading_message(d);
		await render_policy_for_lang(d, policy_urls, lang);
	});
}

function reset_acceptance_gate(d) {
	// Hide the checkbox and lock the accept button.
	d.set_value("accept", 0);
	d.set_df_property("accept", "hidden", 1);
	d.get_primary_btn().prop("disabled", true);
}

async function render_policy_for_lang(d, policy_urls, lang) {
	const url = policy_urls[lang];
	reset_acceptance_gate(d);
	if (!url) {
		show_missing_policy(d, lang);
		return;
	}

	// Create a scrollable container for PDF pages.
	const container = document.createElement("div");
	container.style.height = "340px";
	container.style.overflow = "auto";
	container.style.border = "1px solid #d1d8dd";
	container.style.borderRadius = "6px";
	container.style.padding = "8px";

	d.fields_dict.viewer.$wrapper.empty().append(container);

	const render_id = Date.now();
	d.__render_id = render_id;

	try {
		// Render every PDF page to a canvas.
		const pdf = await pdfjsLib.getDocument(url).promise;
		for (let page_num = 1; page_num <= pdf.numPages; page_num++) {
			if (d.__render_id !== render_id) {
				return;
			}
			const page = await pdf.getPage(page_num);
			const viewport = page.getViewport({ scale: 1.2 });
			const canvas = document.createElement("canvas");
			const context = canvas.getContext("2d");
			canvas.height = viewport.height;
			canvas.width = viewport.width;
			canvas.style.display = "block";
			canvas.style.margin = "0 auto 12px";
			container.appendChild(canvas);
			await page.render({ canvasContext: context, viewport }).promise;
		}
	} catch (err) {
		show_policy_error("Failed to render policy", err);
		throw err;
	}

	// Unlock acceptance when the user scrolls to the bottom.
	container.addEventListener("scroll", () => {
		if (is_at_bottom(container)) {
			show_accept_checkbox(d);
		}
	});

	// If there is no scroll, show acceptance immediately.
	if (is_at_bottom(container)) {
		show_accept_checkbox(d);
	}
}

function set_loading_message(d) {
	const viewer = d.fields_dict.viewer;
	if (!viewer || !viewer.$wrapper) {
		return;
	}
	viewer.$wrapper.html(
		"<div style='padding:12px;color:#4c5a67'>Loading policy...</div>"
	);
}

function allow_dialog_close(d, allow) {
	d.__allow_close = allow;
	// Block the dialog close unless explicitly allowed.
	d.$wrapper.off("hide.bs.modal").on("hide.bs.modal", (e) => {
		if (!d.__allow_close) {
			e.preventDefault();
		}
	});
	// Remove any close icon so the user must accept or decline.
	d.$wrapper.find(".modal-header .btn-close, .modal-header .close").remove();
}

function set_dialog_width(d) {
	const dialog = d.$wrapper.find(".modal-dialog");
	// Set the modal width relative to the viewport.
	dialog.css({
		width: "60vw",
		maxWidth: "60vw",
		minWidth: "320px",
	});
}

function set_dialog_spacing(d) {
	const body = d.$wrapper.find(".modal-body");
	// Reduce the gap below the header.
	body.css("padding-top", "8px");
}

function set_policy_hint(d) {
	const hint = d.fields_dict.policy_hint;
	if (!hint || !hint.$wrapper) {
		return;
	}
	// Insert the instruction line at the top of the dialog.
	hint.$wrapper.html(
		"<div style='padding:2px 0 8px;color:#4c5a67'>Please read full policy and accept it to move forward with your travel request.<br>(Bitte lesen Sie die vollständigen Richtlinien und akzeptieren Sie diese, um mit Ihrer Reiseanfrage fortzufahren.)</div>"
	);
}

function bind_accept_change(d) {
	const accept_field = d.fields_dict.accept;
	if (!accept_field || !accept_field.$input) {
		return;
	}
	const primary_btn = d.get_primary_btn();
	accept_field.$input.off("change.policy_accept");
	// Enable the primary button only when checked.
	accept_field.$input.on("change.policy_accept", () => {
		primary_btn.prop("disabled", !d.get_value("accept"));
	});
}

function show_accept_checkbox(d) {
	// Reveal the checkbox when the user reaches the bottom.
	d.set_df_property("accept", "hidden", 0);
	bind_accept_change(d);
}

function is_at_bottom(container) {
	// Small tolerance to account for rounding.
	return (
		container.scrollTop + container.clientHeight >=
		container.scrollHeight - 4
	);
}

function show_policy_error(title, err) {
	// Display errors in a consistent way.
	const message = err && err.message ? err.message : String(err || "Unknown error");
	frappe.msgprint({
		title: title,
		message,
		indicator: "red",
	});
}

function pick_available_lang(policy_urls, preferred) {
	// Pick the preferred language if it exists, else fall back.
	const normalized =
		preferred && String(preferred).trim().toUpperCase();
	if (normalized && policy_urls[normalized]) {
		return normalized;
	}
	if (policy_urls.EN) {
		return "EN";
	}
	if (policy_urls.DE) {
		return "DE";
	}
	return null;
}

function show_missing_policy(d, lang) {
	const viewer = d.fields_dict.viewer;
	if (!viewer || !viewer.$wrapper) {
		return;
	}
	// Show a friendly message if the PDF is not configured.
	const lang_label = lang ? `(${lang})` : "";
	viewer.$wrapper.html(
		`<div style='padding:12px;color:#4c5a67'>No policy PDF configured ${lang_label}. Please contact the administrator.</div>`
	);
}

const ATTACHMENT_PREVIEWS = [
	{
		attachField: "hotel_attachment",
		previewField: "hotel_attachment_preview",
	},
	{
		attachField: "flight_attachment",
		previewField: "flight_attachment_preview",
	},
    {
		attachField: "flight_2_attachment",
		previewField: "flight_2_attachment_preview",
	},
	{
		attachField: "rent_car_attachment",
		previewField: "rent_car_attachment_preview",
	},
    {
		attachField: "passport",
		previewField: "passport_preview",
	},
    {
		attachField: "personal_id",
		previewField: "personal_id_preview",
	},
    {
		attachField: "license",
		previewField: "license_preview",
	},
	{
		attachField: "hotel_booking_attachment",
		previewField: "hotel_booking_attachment_preview",
	},
	{
		attachField: "flight_1_booking_attachment",
		previewField: "flight_1_booking_attachment_preview",
	},
	{
		attachField: "flight_2_booking_attachment",
		previewField: "flight_2_booking_attachment_preview",
	},
	{
		attachField: "rent_car_booking_attachment",
		previewField: "rent_car_booking_attachment_preview",
	},
];

function render_all_attachment_previews(frm) {
	ATTACHMENT_PREVIEWS.forEach((item) => {
		render_attachment_preview(frm, item.attachField, item.previewField);
	});
}

function render_attachment_preview(frm, attach_field, preview_field) {
	const wrapper = frm.fields_dict[preview_field]?.$wrapper;
	if (!wrapper) {
		return;
	}
	const url = frm.doc[attach_field];
	if (!url) {
		wrapper.empty();
		return;
	}
	const html = get_attachment_preview_html(url, 300);
	wrapper.html(html);
}

function get_attachment_preview_html(url, height = 300) {
	if (!url) return "";
	const lower = url.toLowerCase();
	if (lower.endsWith(".pdf")) {
		return `<iframe src="${url}" style="width:100%;height:${height}px;border:1px solid #d1d8dd;border-radius:6px"></iframe>`;
	}
	if (lower.match(/\.(png|jpg|jpeg|gif|webp)$/)) {
		return `<div style="width:100%;height:${height}px;border:1px solid #d1d8dd;border-radius:8px;display:flex;align-items:center;justify-content:center;background:#f8f9fa;overflow:hidden"><img src="${url}" style="max-width:100%;max-height:100%;object-fit:contain"/></div>`;
	}
	return `<a href="${url}" target="_blank" rel="noopener noreferrer">View attachment</a>`;
}

// Child-table hooks: re-render companion preview whenever rows change
frappe.ui.form.on("Business Trip Companion", {
	first_name: function (frm, cdt, cdn) { render_companions_preview(frm); },
	last_name: function (frm, cdt, cdn) { render_companions_preview(frm); },
	passport: function (frm, cdt, cdn) { render_companions_preview(frm); },
	personal_id: function (frm, cdt, cdn) { render_companions_preview(frm); },
	license: function (frm, cdt, cdn) { render_companions_preview(frm); },
});

function escapeHtml(unsafe) {
	if (!unsafe) return "";
	return String(unsafe)
		.replace(/&/g, "&amp;")
		.replace(/</g, "&lt;")
		.replace(/>/g, "&gt;")
		.replace(/"/g, "&quot;")
		.replace(/'/g, "&#039;");
}

function render_companions_preview(frm) {
	const field = frm.fields_dict["companions_docs_preview"];
	if (!field || !field.$wrapper) return;

	const rows = frm.doc.additional_travelers || [];
	if (!rows.length) {
		field.$wrapper.empty();
		return;
	}

	let html = "";
	rows.forEach((row, idx) => {
		const displayName = (row.first_name || row.last_name)
			? `${escapeHtml(row.first_name || "")} ${escapeHtml(row.last_name || "")}`.trim()
			: `Companion ${idx + 1}`;

		html += `<div style="margin-bottom:14px;padding:10px;border:1px solid #e9ecef;border-radius:6px">`;
		html += `<div style="text-align:center; font-size:24px; line-height:1.2; font-weight:800;margin-bottom:10px; margin-top:10px"">Documents for ${displayName}</div>`;

		const docFields = [
			{ key: "passport", label: "Passport" },
			{ key: "personal_id", label: "Personal ID" },
			{ key: "license", label: "License" },
		];

		docFields.forEach((f) => {
			const url = row[f.key];
			html += `<div style="margin-bottom:10px">`;
			html += `<div style="font-size:1.2rem; font-weight:700;margin-bottom:6px">${f.label}</div>`;
			if (!url) {
				html += `<div style="color:#6c757d"><em>Not provided</em></div>`;
			} else {
				html += get_attachment_preview_html(url, 300);
			}
			html += `</div>`;
		});

		html += `</div>`;
	});

	field.$wrapper.html(html);
}
