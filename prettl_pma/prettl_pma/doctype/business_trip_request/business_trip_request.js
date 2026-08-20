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
		setup_tab_navigation(frm);
		setup_submit_cta(frm);
	},
	after_save: function (frm) {
		// Reminder after save (e.g. after filling details) so employees don't leave it in Draft.
		setup_submit_cta(frm, { force_reminder: true });
	},
	on_tab_change: function (frm) {
		update_tab_navigation(frm);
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
	additional_travelers_add: function (frm) {
		render_companions_preview(frm);
	},
	additional_travelers_remove: function (frm) {
		render_companions_preview(frm);
	},
});

const BTR_SUBMIT_ACTION = "Submit";

function setup_submit_cta(frm, opts = {}) {
	bind_dirty_submit_guard(frm);

	// Hide Submit while unsaved — avoids save+submit race that shows the Draft popup.
	if (frm.is_new() || frm.doc.workflow_state !== "Draft" || frm.is_dirty()) {
		clear_submit_cta(frm);
		return;
	}

	if (frm.__btr_submitting) {
		clear_submit_cta(frm);
		return;
	}

	frappe.workflow.get_transitions(frm.doc).then((transitions) => {
		// Re-check after async: state may have changed (e.g. Submit already applied).
		if (
			frm.__btr_submitting ||
			frm.is_dirty() ||
			frm.doc.workflow_state !== "Draft" ||
			!can_submit_draft(frm, transitions)
		) {
			clear_submit_cta(frm);
			return;
		}

		const $btn = frm.add_custom_button(__(BTR_SUBMIT_ACTION), () => {
			submit_btr_for_approval(frm);
		});
		$btn.addClass("btn-primary");

		show_draft_submit_reminder(frm, opts.force_reminder);
	});
}

function bind_dirty_submit_guard(frm) {
	if (frm.__btr_dirty_submit_bound) {
		return;
	}
	frm.__btr_dirty_submit_bound = true;
	frm.$wrapper.on("dirty.btr_submit", () => {
		clear_submit_cta(frm);
	});
}

function clear_submit_cta(frm) {
	frm.remove_custom_button(__(BTR_SUBMIT_ACTION));
}

function can_submit_draft(frm, transitions) {
	if (frm.is_dirty() || frm.doc.__unsaved === 1) {
		return false;
	}

	return (transitions || []).some((transition) => {
		if (transition.action !== BTR_SUBMIT_ACTION) {
			return false;
		}
		if (!frappe.user_roles.includes(transition.allowed)) {
			return false;
		}
		const user = frappe.session.user;
		if (user === "Administrator" || transition.allow_self_approval || user !== frm.doc.owner) {
			return true;
		}
		return false;
	});
}

function show_draft_submit_reminder(frm, force = false) {
	if (
		frm.__btr_submitting ||
		frm.__policy_dialog_open ||
		frm.is_dirty() ||
		frm.doc.workflow_state !== "Draft"
	) {
		return;
	}
	if (!force && frm.__btr_draft_reminder_shown) {
		return;
	}
	frm.__btr_draft_reminder_shown = true;

	const d = new frappe.ui.Dialog({
		title: __("Submit your request"),
		fields: [
			{
				fieldtype: "HTML",
				options: `<p>${__(
					"This Business Trip Request is still in Draft. Please submit it so your approver can review it."
				)}</p>`,
			},
		],
		primary_action_label: __(BTR_SUBMIT_ACTION),
		primary_action: () => {
			d.hide();
			submit_btr_for_approval(frm);
		},
		secondary_action_label: __("Later"),
		secondary_action: () => d.hide(),
	});
	d.show();
}

async function submit_btr_for_approval(frm) {
	frm.__btr_submitting = true;
	try {
		if (frm.is_dirty()) {
			await frm.save();
		}

		if (frm.states?.handle_workflow_action) {
			frm.states.handle_workflow_action({ action: BTR_SUBMIT_ACTION });
			return;
		}

		frappe.dom.freeze();
		frm.selected_workflow_action = BTR_SUBMIT_ACTION;
		try {
			await frm.script_manager.trigger("before_workflow_action");
			const doc = await frappe.xcall("frappe.model.workflow.apply_workflow", {
				doc: frm.doc,
				action: BTR_SUBMIT_ACTION,
			});
			frappe.model.sync(doc);
			frm.refresh();
			frm.selected_workflow_action = null;
			await frm.script_manager.trigger("after_workflow_action");
		} finally {
			frappe.dom.unfreeze();
		}
	} finally {
		frm.__btr_submitting = false;
	}
}

function get_visible_btr_tabs(frm) {
	// Only navigate tabs the current user can actually see.
	// Booking Updates is typically hidden for users without permlevel 1
	// (Travel Manager), so it is automatically excluded here.
	return (frm.layout?.tabs || []).filter((tab) => !tab.hidden && !tab.is_hidden?.());
}

function get_active_tab_index(frm, tabs) {
	const active = frm.get_active_tab?.();
	if (!active) {
		return 0;
	}
	const idx = tabs.findIndex(
		(tab) => tab === active || tab.df?.fieldname === active.df?.fieldname
	);
	return idx >= 0 ? idx : 0;
}

function setup_tab_navigation(frm) {
	if (!frm.layout?.tabs_content?.length) {
		return;
	}

	let $nav = frm.$wrapper.find(".btr-tab-nav");
	if (!$nav.length) {
		$nav = $(`
			<div class="btr-tab-nav" style="
				display: flex;
				justify-content: space-between;
				align-items: center;
				gap: 12px;
				margin-top: 12px;
				padding: 12px 20px 8px;
			">
				<button type="button" class="btn btn-default btr-tab-prev">
					${__("Previous")}
				</button>
				<button type="button" class="btn btn-primary btr-tab-next" style="margin-left: auto;">
					${__("Next")}
				</button>
			</div>
		`);
		frm.layout.tabs_content.after($nav);

		$nav.find(".btr-tab-prev").on("click", () => navigate_btr_tab(frm, -1));
		$nav.find(".btr-tab-next").on("click", () => navigate_btr_tab(frm, 1));
	}

	update_tab_navigation(frm);
}

function navigate_btr_tab(frm, direction) {
	const tabs = get_visible_btr_tabs(frm);
	if (tabs.length < 2) {
		return;
	}

	const idx = get_active_tab_index(frm, tabs);
	const target = tabs[idx + direction];
	if (!target) {
		return;
	}

	target.set_active();
	frm.layout?.tabs_content?.[0]?.scrollIntoView?.({ behavior: "smooth", block: "start" });
}

function update_tab_navigation(frm) {
	const $nav = frm.$wrapper.find(".btr-tab-nav");
	if (!$nav.length) {
		return;
	}

	const tabs = get_visible_btr_tabs(frm);
	if (tabs.length < 2) {
		$nav.hide();
		return;
	}

	$nav.show();
	const idx = get_active_tab_index(frm, tabs);
	const is_first = idx <= 0;
	const is_last = idx >= tabs.length - 1;

	$nav.find(".btr-tab-prev").toggle(!is_first);
	$nav.find(".btr-tab-next").toggle(!is_last);
}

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
	if (!visa_url || !isSafeExternalUrl(visa_url)) {
		frm.set_df_property("visa_rules_ack", "description", "Visa regulations:");
		return;
	}

	const link = document.createElement("a");
	link.href = normalizeUrlString(visa_url);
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
	apply_policy_dialog_layout(d);
	set_policy_hint(d);
	initialize_dialog_controls(d);
	bind_language_change(d, policy_urls, frm);
	bind_policy_dialog_resize(d);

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
		unbind_policy_dialog_resize(d);
		// Release PDF.js worker memory when the dialog is fully dismissed.
		cleanup_policy_viewer(d);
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

const POLICY_PDF_MAX_FIT_SCALE = 1.5;
const POLICY_LAZY_SCROLL_THRESHOLD = 200;
const POLICY_VIEWER_H_PAD = 16;
const POLICY_ZOOM_MIN = 0.75;
const POLICY_ZOOM_MAX = 3;

function cleanup_policy_viewer(d) {
	if (d.__policy_container && d.__policy_scroll_handler) {
		d.__policy_container.removeEventListener("scroll", d.__policy_scroll_handler);
	}
	if (d.__policy_pinch_cleanup) {
		d.__policy_pinch_cleanup();
	}
	if (d.__policy_resize_observer) {
		d.__policy_resize_observer.disconnect();
	}
	// Destroy the PDF document to release the PDF.js worker memory.
	// This must happen before nulling state so we still have the reference.
	if (d.__policy_state && d.__policy_state.pdf) {
		d.__policy_state.pdf.destroy().catch(() => {});
	}
	d.__policy_scroll_handler = null;
	d.__policy_pinch_cleanup = null;
	d.__policy_resize_observer = null;
	d.__policy_container = null;
	d.__policy_state = null;
}

function get_default_policy_zoom() {
	return (window.innerWidth || 0) < 768 ? 1.5 : 1;
}

function clamp_policy_zoom(zoom) {
	return Math.min(POLICY_ZOOM_MAX, Math.max(POLICY_ZOOM_MIN, zoom));
}

function get_policy_fit_scale(page, container) {
	const base = page.getViewport({ scale: 1 });
	const available = Math.max(
		(container.clientWidth || 0) - POLICY_VIEWER_H_PAD,
		120
	);
	return Math.min(available / base.width, POLICY_PDF_MAX_FIT_SCALE);
}

async function render_policy_page(pdf, page_num, container, zoom = 1) {
	const page = await pdf.getPage(page_num);
	const fit = get_policy_fit_scale(page, container);
	const logical_scale = fit * zoom;
	const dpr = Math.min(window.devicePixelRatio || 1, 2);
	const viewport = page.getViewport({ scale: logical_scale * dpr });
	const css_viewport = page.getViewport({ scale: logical_scale });
	const canvas = document.createElement("canvas");
	const context = canvas.getContext("2d");
	canvas.width = viewport.width;
	canvas.height = viewport.height;
	canvas.style.display = "block";
	canvas.style.width = `${css_viewport.width}px`;
	canvas.style.height = `${css_viewport.height}px`;
	canvas.style.maxWidth = "none";
	canvas.style.margin = "0 auto 12px";
	await page.render({ canvasContext: context, viewport }).promise;
	return canvas;
}

function get_policy_viewer_height() {
	const vh = window.innerHeight || 800;
	if (vh < 560) {
		return Math.max(220, Math.floor(vh * 0.45));
	}
	if (vh < 760) {
		return Math.max(280, Math.floor(vh * 0.5));
	}
	return 400;
}

function bind_policy_pinch_zoom(d, container) {
	let start_distance = 0;
	let start_zoom = 1;
	let pinch_timer = null;

	const distance = (touches) => {
		const [a, b] = touches;
		const dx = a.clientX - b.clientX;
		const dy = a.clientY - b.clientY;
		return Math.hypot(dx, dy);
	};

	const on_start = (e) => {
		if (e.touches.length === 2) {
			start_distance = distance(e.touches);
			start_zoom = d.__policy_state?.zoom || 1;
		}
	};
	const on_move = (e) => {
		if (e.touches.length !== 2 || !start_distance || !d.__policy_state) {
			return;
		}
		e.preventDefault();
		const ratio = distance(e.touches) / start_distance;
		d.__policy_state.zoom = clamp_policy_zoom(start_zoom * ratio);
		d.__policy_state.user_zoomed = true;
		clearTimeout(pinch_timer);
		pinch_timer = setTimeout(() => {
			reresize_rendered_policy_pages(d, container, true);
		}, 120);
	};
	const on_end = () => {
		start_distance = 0;
		clearTimeout(pinch_timer);
		if (d.__policy_state?.user_zoomed) {
			reresize_rendered_policy_pages(d, container, true);
		}
	};

	container.addEventListener("touchstart", on_start, { passive: true });
	container.addEventListener("touchmove", on_move, { passive: false });
	container.addEventListener("touchend", on_end);
	container.addEventListener("touchcancel", on_end);

	d.__policy_pinch_cleanup = () => {
		clearTimeout(pinch_timer);
		container.removeEventListener("touchstart", on_start);
		container.removeEventListener("touchmove", on_move);
		container.removeEventListener("touchend", on_end);
		container.removeEventListener("touchcancel", on_end);
	};
}

function are_all_policy_pages_rendered(state) {
	return Boolean(state && state.next_page > state.num_pages);
}

function is_near_policy_bottom(container) {
	return (
		container.scrollTop + container.clientHeight >=
		container.scrollHeight - POLICY_LAZY_SCROLL_THRESHOLD
	);
}

function update_policy_accept_gate(d, container) {
	const state = d.__policy_state;
	if (!state || d.__render_id !== state.render_id) {
		return;
	}
	// Require the full PDF to be rendered and the user to reach the bottom.
	if (!are_all_policy_pages_rendered(state)) {
		return;
	}
	if (is_at_bottom(container)) {
		show_accept_checkbox(d);
	}
}

function get_or_create_policy_footer(container) {
	let footer = container.querySelector(".policy-lazy-footer");
	if (!footer) {
		footer = document.createElement("div");
		footer.className = "policy-lazy-footer";
		footer.style.padding = "8px 0";
		footer.style.textAlign = "center";
		footer.style.color = "#4c5a67";
		footer.style.fontSize = "12px";
		container.appendChild(footer);
	}
	return footer;
}

function update_policy_footer(d, container) {
	const state = d.__policy_state;
	if (!state) {
		return;
	}

	const footer = get_or_create_policy_footer(container);
	if (are_all_policy_pages_rendered(state)) {
		footer.textContent = "";
		footer.style.display = "none";
		return;
	}

	footer.style.display = "block";
	footer.textContent = state.rendering
		? "Loading next page..."
		: "Scroll down to continue reading...";
}

async function render_next_policy_page(d, container) {
	const state = d.__policy_state;
	if (!state || state.rendering || state.next_page > state.num_pages) {
		return false;
	}
	if (d.__render_id !== state.render_id) {
		return false;
	}

	state.rendering = true;
	update_policy_footer(d, container);
	const page_num = state.next_page;

	try {
		const canvas = await render_policy_page(
			state.pdf,
			page_num,
			container,
			state.zoom || 1
		);
		if (d.__render_id !== state.render_id) {
			return false;
		}
		container.insertBefore(canvas, get_or_create_policy_footer(container));
		state.next_page += 1;
		update_policy_footer(d, container);
		return true;
	} finally {
		state.rendering = false;
		update_policy_footer(d, container);
	}
}

async function reresize_rendered_policy_pages(d, container, force = false) {
	const state = d.__policy_state;
	if (!state || !state.pdf || state.rendering) {
		return;
	}
	if (d.__render_id !== state.render_id) {
		return;
	}

	const pages_rendered = state.next_page - 1;
	if (pages_rendered < 1) {
		return;
	}

	const width = container.clientWidth;
	if (!force && width && width === state.last_fit_width) {
		return;
	}

	state.rendering = true;
	try {
		const scroll_ratio =
			container.scrollHeight > 0
				? container.scrollTop / container.scrollHeight
				: 0;
		container.querySelectorAll("canvas").forEach((el) => el.remove());

		for (let page_num = 1; page_num <= pages_rendered; page_num++) {
			if (d.__render_id !== state.render_id) {
				return;
			}
			const canvas = await render_policy_page(
				state.pdf,
				page_num,
				container,
				state.zoom || 1
			);
			container.insertBefore(canvas, get_or_create_policy_footer(container));
		}

		state.last_fit_width = container.clientWidth;
		container.scrollTop = scroll_ratio * container.scrollHeight;
	} finally {
		state.rendering = false;
		update_policy_footer(d, container);
		update_policy_accept_gate(d, container);
	}
}

async function maybe_render_more_policy_pages(d, container) {
	const state = d.__policy_state;
	if (!state || state.rendering || d.__render_id !== state.render_id) {
		return;
	}

	const should_load =
		state.next_page <= state.num_pages &&
		(is_near_policy_bottom(container) || is_at_bottom(container));

	if (!should_load) {
		return;
	}

	await render_next_policy_page(d, container);

	// Short pages may fit without scrolling; keep loading while still at the bottom.
	if (
		state.next_page <= state.num_pages &&
		is_at_bottom(container) &&
		!state.rendering
	) {
		await maybe_render_more_policy_pages(d, container);
	}
}

function setup_policy_lazy_scroll(d, container) {
	const handler = () => {
		maybe_render_more_policy_pages(d, container).then(() => {
			update_policy_accept_gate(d, container);
		});
	};
	d.__policy_scroll_handler = handler;
	d.__policy_container = container;
	container.addEventListener("scroll", handler);
	bind_policy_pinch_zoom(d, container);

	if (typeof ResizeObserver !== "undefined") {
		let resize_timer = null;
		d.__policy_resize_observer = new ResizeObserver(() => {
			clearTimeout(resize_timer);
			resize_timer = setTimeout(() => {
				reresize_rendered_policy_pages(d, container);
			}, 150);
		});
		d.__policy_resize_observer.observe(container);
	}
}

async function render_policy_for_lang(d, policy_urls, lang) {
	const url = policy_urls[lang];
	reset_acceptance_gate(d);
	cleanup_policy_viewer(d);

	if (!url) {
		show_missing_policy(d, lang);
		return;
	}
	if (!isSafeAttachmentUrl(url)) {
		show_invalid_policy_url(d);
		return;
	}

	const safe_url = resolveSafeAttachmentUrl(url);
	if (!safe_url) {
		show_invalid_policy_url(d);
		return;
	}

	// Create a scrollable container for PDF pages; height adapts to viewport.
	const container = document.createElement("div");
	container.className = "prettl-policy-viewer";
	container.style.height = `${get_policy_viewer_height()}px`;
	container.style.overflow = "auto";
	container.style.border = "1px solid #d1d8dd";
	container.style.borderRadius = "6px";
	container.style.padding = "8px";
	container.style.boxSizing = "border-box";
	container.style.maxWidth = "100%";
	container.style.touchAction = "pan-x pan-y";

	d.fields_dict.viewer.$wrapper.empty().append(container);

	const render_id = Date.now();
	d.__render_id = render_id;
	const initial_zoom = get_default_policy_zoom();

	try {
		const pdf = await pdfjsLib.getDocument(safe_url).promise;
		if (d.__render_id !== render_id) {
			// A newer render started while this one was loading; free the worker memory.
			pdf.destroy().catch(() => {});
			return;
		}

		d.__policy_state = {
			pdf,
			render_id,
			next_page: 1,
			num_pages: pdf.numPages,
			rendering: false,
			last_fit_width: container.clientWidth,
			zoom: initial_zoom,
			user_zoomed: false,
		};

		const first_canvas = await render_policy_page(
			pdf,
			1,
			container,
			initial_zoom
		);
		if (d.__render_id !== render_id) {
			// Superseded after page 1 rendered; state already cleaned up by the new render.
			pdf.destroy().catch(() => {});
			return;
		}

		container.appendChild(first_canvas);
		d.__policy_state.next_page = 2;
		d.__policy_state.last_fit_width = container.clientWidth;
		get_or_create_policy_footer(container);
		update_policy_footer(d, container);
		setup_policy_lazy_scroll(d, container);

		// Load additional short pages that fit without scrolling yet.
		await maybe_render_more_policy_pages(d, container);
		update_policy_accept_gate(d, container);
	} catch (err) {
		show_policy_error("Failed to render policy", err);
		throw err;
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

function apply_policy_dialog_layout(d) {
	const wrapper = d.$wrapper;
	const dialog = wrapper.find(".modal-dialog");
	const content = wrapper.find(".modal-content");
	const body = wrapper.find(".modal-body");
	const footer = wrapper.find(".modal-footer");
	const narrow = (window.innerWidth || 0) < 576;

	wrapper.addClass("prettl-policy-dialog");

	wrapper.find(".modal-title").css({
		fontSize: narrow ? "15px" : "",
		lineHeight: "1.3",
		whiteSpace: "normal",
		wordBreak: "break-word",
		paddingRight: "8px",
	});

	dialog.css({
		width: "min(920px, calc(100vw - 24px))",
		maxWidth: "min(920px, calc(100vw - 24px))",
		minWidth: "0",
		margin: "12px auto",
	});

	content.css({
		maxHeight: "calc(100vh - 24px)",
		display: "flex",
		flexDirection: "column",
		overflow: "hidden",
	});

	body.css({
		paddingTop: "8px",
		paddingLeft: narrow ? "12px" : "",
		paddingRight: narrow ? "12px" : "",
		overflowY: "auto",
		flex: "1 1 auto",
		minHeight: "0",
	});

	footer.css({
		display: "flex",
		flexWrap: "wrap",
		gap: "8px",
		justifyContent: narrow ? "stretch" : "flex-end",
	});

	footer.find(".btn").css({
		flex: narrow ? "1 1 100%" : "",
		width: narrow ? "100%" : "",
		margin: narrow ? "0" : "",
	});

	const viewer = wrapper.find(".prettl-policy-viewer");
	if (viewer.length) {
		viewer.css("height", `${get_policy_viewer_height()}px`);
	}
}

function bind_policy_dialog_resize(d) {
	unbind_policy_dialog_resize(d);
	let timer = null;
	d.__policy_window_resize = () => {
		clearTimeout(timer);
		timer = setTimeout(() => {
			apply_policy_dialog_layout(d);
			if (d.__policy_container) {
				reresize_rendered_policy_pages(d, d.__policy_container);
			}
		}, 150);
	};
	$(window).on("resize.prettl_policy_dialog", d.__policy_window_resize);
}

function unbind_policy_dialog_resize(d) {
	if (d.__policy_window_resize) {
		$(window).off("resize.prettl_policy_dialog", d.__policy_window_resize);
		d.__policy_window_resize = null;
	}
}

function set_policy_hint(d) {
	const hint = d.fields_dict.policy_hint;
	if (!hint || !hint.$wrapper) {
		return;
	}
	// Insert the instruction line at the top of the dialog.
	hint.$wrapper.html(
		"<div style='padding:2px 0 8px;color:#4c5a67;line-height:1.4;word-break:break-word'>Please read full policy and accept it to move forward with your travel request.<br>(Bitte lesen Sie die vollständigen Richtlinien und akzeptieren Sie diese, um mit Ihrer Reiseanfrage fortzufahren.)</div>"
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

function show_invalid_policy_url(d) {
	const viewer = d.fields_dict.viewer;
	if (!viewer || !viewer.$wrapper) {
		return;
	}
	viewer.$wrapper.empty().append(createPreviewFallbackMessage());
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

function ensure_preview_cache(frm) {
	// Frappe can reuse the same form object when the user navigates between
	// documents of the same DocType.  Detect that case by comparing the
	// current doc name against the one the cache was built for, and wipe
	// both caches so every preview is rebuilt for the new document.
	const current_doc = frm.doc.name || "";
	if (frm.__preview_doc_name !== current_doc) {
		frm.__attachment_preview_cache = {};
		frm.__companions_preview_signature = null;
		frm.__preview_doc_name = current_doc;
	}
}

function get_companions_preview_signature(rows) {
	return JSON.stringify(
		(rows || []).map((row) => ({
			first_name: row.first_name || "",
			last_name: row.last_name || "",
			passport: row.passport || "",
			personal_id: row.personal_id || "",
			license: row.license || "",
		}))
	);
}

function render_attachment_preview(frm, attach_field, preview_field) {
	const wrapper = frm.fields_dict[preview_field]?.$wrapper;
	if (!wrapper) {
		return;
	}

	ensure_preview_cache(frm);
	const url = frm.doc[attach_field] || "";
	const cached_url = frm.__attachment_preview_cache[preview_field];

	if (cached_url === url) {
		return;
	}

	wrapper.empty();

	if (!url) {
		frm.__attachment_preview_cache[preview_field] = "";
		return;
	}

	appendAttachmentPreview(wrapper[0], url, 300);
	frm.__attachment_preview_cache[preview_field] = url;
}

const DANGEROUS_URL_SCHEME = /^(javascript|data|vbscript|blob):/i;
const PREVIEW_IMAGE_EXTENSIONS = /\.(png|jpe?g|gif|webp)$/i;

function normalizeUrlString(url) {
	if (url === null || url === undefined) {
		return "";
	}
	return String(url).trim();
}

function isAllowedFrappeFilePath(pathname) {
	return (
		pathname.startsWith("/files/") || pathname.startsWith("/private/files/")
	);
}

function isTrustedAttachmentOrigin(url_origin, page_origin) {
	if (url_origin === page_origin) {
		return true;
	}

	try {
		const url = new URL(url_origin);
		const page = new URL(page_origin);
		if (url.protocol !== page.protocol || url.port !== page.port) {
			return false;
		}

		const trusted_hostnames = new Set(["localhost", "127.0.0.1", page.hostname]);
		if (page.hostname.endsWith(".local")) {
			trusted_hostnames.add(page.hostname);
		}
		if (url.hostname.endsWith(".local")) {
			trusted_hostnames.add(url.hostname);
		}

		return (
			trusted_hostnames.has(url.hostname) &&
			trusted_hostnames.has(page.hostname)
		);
	} catch {
		return false;
	}
}

function isSafeAttachmentUrl(url) {
	const trimmed = normalizeUrlString(url);
	if (!trimmed || DANGEROUS_URL_SCHEME.test(trimmed)) {
		return false;
	}

	if (isAllowedFrappeFilePath(trimmed)) {
		return true;
	}

	try {
		const parsed = new URL(trimmed, window.location.origin);
		if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
			return false;
		}
		if (!isAllowedFrappeFilePath(parsed.pathname)) {
			return false;
		}
		return isTrustedAttachmentOrigin(parsed.origin, window.location.origin);
	} catch {
		return false;
	}
}

function resolveSafeAttachmentUrl(url) {
	if (!isSafeAttachmentUrl(url)) {
		return null;
	}

	const trimmed = normalizeUrlString(url);
	if (trimmed.startsWith("/")) {
		return trimmed;
	}

	try {
		const parsed = new URL(trimmed, window.location.origin);
		return parsed.pathname + parsed.search;
	} catch {
		return null;
	}
}

function isSafeExternalUrl(url) {
	const trimmed = normalizeUrlString(url);
	if (!trimmed || DANGEROUS_URL_SCHEME.test(trimmed)) {
		return false;
	}

	try {
		return new URL(trimmed).protocol === "https:";
	} catch {
		return false;
	}
}

function createPreviewFallbackMessage() {
	const message = document.createElement("div");
	message.textContent =
		"Preview unavailable — invalid or unsupported attachment URL.";
	message.style.padding = "12px";
	message.style.color = "#4c5a67";
	message.style.border = "1px solid #d1d8dd";
	message.style.borderRadius = "6px";
	message.style.background = "#f8f9fa";
	return message;
}

function appendAttachmentPreview(container, url, height = 300) {
	const dom_container = resolveDomContainer(container);
	if (!dom_container) {
		return;
	}

	if (!isSafeAttachmentUrl(url)) {
		dom_container.appendChild(createPreviewFallbackMessage());
		return;
	}

	const safe_url = resolveSafeAttachmentUrl(url);
	if (!safe_url) {
		dom_container.appendChild(createPreviewFallbackMessage());
		return;
	}

	const lower_url = safe_url.toLowerCase();

	if (lower_url.endsWith(".pdf")) {
		const iframe = document.createElement("iframe");
		iframe.src = safe_url;
		iframe.style.width = "100%";
		iframe.style.height = `${height}px`;
		iframe.style.border = "1px solid #d1d8dd";
		iframe.style.borderRadius = "6px";
		dom_container.appendChild(iframe);
		return;
	}

	if (PREVIEW_IMAGE_EXTENSIONS.test(lower_url)) {
		const frame = document.createElement("div");
		frame.style.width = "100%";
		frame.style.height = `${height}px`;
		frame.style.border = "1px solid #d1d8dd";
		frame.style.borderRadius = "8px";
		frame.style.display = "flex";
		frame.style.alignItems = "center";
		frame.style.justifyContent = "center";
		frame.style.background = "#f8f9fa";
		frame.style.overflow = "hidden";

		const img = document.createElement("img");
		img.src = safe_url;
		img.alt = "Attachment preview";
		img.style.maxWidth = "100%";
		img.style.maxHeight = "100%";
		img.style.objectFit = "contain";
		frame.appendChild(img);
		dom_container.appendChild(frame);
		return;
	}

	const link = document.createElement("a");
	link.href = safe_url;
	link.target = "_blank";
	link.rel = "noopener noreferrer";
	link.textContent = "View attachment";
	dom_container.appendChild(link);
}

function resolveDomContainer(container) {
	if (container instanceof HTMLElement) {
		return container;
	}
	if (container && container[0] instanceof HTMLElement) {
		return container[0];
	}
	return null;
}

// Child-table hooks: re-render companion preview whenever rows change
frappe.ui.form.on("Business Trip Companion", {
	first_name: function (frm, cdt, cdn) { render_companions_preview(frm); },
	last_name: function (frm, cdt, cdn) { render_companions_preview(frm); },
	passport: function (frm, cdt, cdn) { render_companions_preview(frm); },
	personal_id: function (frm, cdt, cdn) { render_companions_preview(frm); },
	license: function (frm, cdt, cdn) { render_companions_preview(frm); },
});

function render_companions_preview(frm) {
	const field = frm.fields_dict.companions_docs_preview;
	if (!field || !field.$wrapper) {
		return;
	}

	ensure_preview_cache(frm);
	const rows = frm.doc.additional_travelers || [];
	const signature = get_companions_preview_signature(rows);

	if (frm.__companions_preview_signature === signature) {
		return;
	}

	const wrapper = field.$wrapper[0];
	field.$wrapper.empty();

	if (!rows.length) {
		frm.__companions_preview_signature = signature;
		return;
	}

	const doc_fields = [
		{ key: "passport", label: "Passport" },
		{ key: "personal_id", label: "Personal ID" },
		{ key: "license", label: "License" },
	];

	rows.forEach((row, idx) => {
		const card = document.createElement("div");
		card.style.marginBottom = "14px";
		card.style.padding = "10px";
		card.style.border = "1px solid #e9ecef";
		card.style.borderRadius = "6px";

		const title = document.createElement("div");
		title.style.textAlign = "center";
		title.style.fontSize = "24px";
		title.style.lineHeight = "1.2";
		title.style.fontWeight = "800";
		title.style.marginBottom = "10px";
		title.style.marginTop = "10px";
		if (row.first_name || row.last_name) {
			title.textContent = `Documents for ${`${row.first_name || ""} ${row.last_name || ""}`.trim()}`;
		} else {
			title.textContent = `Documents for Companion ${idx + 1}`;
		}
		card.appendChild(title);

		doc_fields.forEach((doc_field) => {
			const url = row[doc_field.key];
			if (!url) {
				return;
			}

			const section = document.createElement("div");
			section.style.marginBottom = "10px";

			const label = document.createElement("div");
			label.style.fontSize = "1.2rem";
			label.style.fontWeight = "700";
			label.style.marginBottom = "6px";
			label.textContent = doc_field.label;
			section.appendChild(label);

			appendAttachmentPreview(section, url, 300);
			card.appendChild(section);
		});

		wrapper.appendChild(card);
	});

	frm.__companions_preview_signature = signature;
}
