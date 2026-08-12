app_name = "prettl_pma"
app_title = "Prettl PMA"
app_publisher = "GirmanTech"
app_description = "Travel Management System"
app_email = "sanjay.malik@girmantech.com"
app_license = "mit"


fixtures = [
    # {"dt": "Workflow", "filters": [["name", "in", ["BTR workflow"]]]},
    # {"dt": "Workflow State", "filters": [["name", "in", [
    #     "Draft",
    #     "Pending HOD Approval",
    #     "Rejected",
    #     "Approved by HOD",
    #     "Booking Completed",
    #     "Cancel",
    #     "Cancelled"
    # ]]]},
    # {"dt": "Workflow Action Master", "filters": [["name", "in", [
    #     "Submit",
    #     "Approve",
    #     "Reject",
    #     "Request Cancel",
    #     "Approval Cancel",
    #     "Cancel",
    #     "Mark Booking Completed"
    # ]]]},
    # {"dt": "Role", "filters": [["name", "in", [
    #     "Travel Manager"
    # ]]]},
    {"dt": "Custom DocPerm", "filters": [["parent", "in", [
        "Employee",
        "Business Trip Request",
        "Travel Policy Settings",
        "Travel Visa Settings"
    ]]]},
    # {"dt": "Notification", "filters": [["name", "in", [
    #     "Notification for HOD for BTR Approval",
    #     "Notification for TM for BTR Booking"
    # ]]]}
]

# Apps
# ------------------

# required_apps = []

# Each item in the list will be shown as an app in the apps page
# add_to_apps_screen = [
# 	{
# 		"name": "prettl_pma",
# 		"logo": "/assets/prettl_pma/logo.png",
# 		"title": "Prettl PMA",
# 		"route": "/prettl_pma",
# 		"has_permission": "prettl_pma.api.permission.has_app_permission"
# 	}
# ]

# Includes in <head>
# ------------------

# include js, css files in header of desk.html
# app_include_css = "/assets/prettl_pma/css/prettl_pma.css"
# app_include_js = "/assets/prettl_pma/js/prettl_pma.js"

# include js, css files in header of web template
# web_include_css = "/assets/prettl_pma/css/prettl_pma.css"
# web_include_js = "/assets/prettl_pma/js/prettl_pma.js"

# include custom scss in every website theme (without file extension ".scss")
# website_theme_scss = "prettl_pma/public/scss/website"

# include js, css files in header of web form
# webform_include_js = {"doctype": "public/js/doctype.js"}
# webform_include_css = {"doctype": "public/css/doctype.css"}

# include js in page
# page_js = {"page" : "public/js/file.js"}

# include js in doctype views
# doctype_js = {"doctype" : "public/js/doctype.js"}
# doctype_list_js = {"doctype" : "public/js/doctype_list.js"}
# doctype_tree_js = {"doctype" : "public/js/doctype_tree.js"}
# doctype_calendar_js = {"doctype" : "public/js/doctype_calendar.js"}

# Svg Icons
# ------------------
# include app icons in desk
# app_include_icons = "prettl_pma/public/icons.svg"

# Home Pages
# ----------

# application home page (will override Website Settings)
# home_page = "login"

# website user home page (by Role)
# role_home_page = {
# 	"Role": "home_page"
# }

# Generators
# ----------

# automatically create page for each record of this doctype
# website_generators = ["Web Page"]

# automatically load and sync documents of this doctype from downstream apps
# importable_doctypes = [doctype_1]

# Jinja
# ----------

# add methods and filters to jinja environment
# jinja = {
# 	"methods": "prettl_pma.utils.jinja_methods",
# 	"filters": "prettl_pma.utils.jinja_filters"
# }

# Installation
# ------------

# before_install = "prettl_pma.install.before_install"
# after_install = "prettl_pma.install.after_install"

# Uninstallation
# ------------

# before_uninstall = "prettl_pma.uninstall.before_uninstall"
# after_uninstall = "prettl_pma.uninstall.after_uninstall"

# Integration Setup
# ------------------
# To set up dependencies/integrations with other apps
# Name of the app being installed is passed as an argument

# before_app_install = "prettl_pma.utils.before_app_install"
# after_app_install = "prettl_pma.utils.after_app_install"

# Integration Cleanup
# -------------------
# To clean up dependencies/integrations with other apps
# Name of the app being uninstalled is passed as an argument

# before_app_uninstall = "prettl_pma.utils.before_app_uninstall"
# after_app_uninstall = "prettl_pma.utils.after_app_uninstall"

# Desk Notifications
# ------------------
# See frappe.core.notifications.get_notification_config

# notification_config = "prettl_pma.notifications.get_notification_config"

# Permissions
# -----------
# Permissions evaluated in scripted ways

# permission_query_conditions = {
# 	"Event": "frappe.desk.doctype.event.event.get_permission_query_conditions",
# }
permission_query_conditions = {
    "Business Trip Request": "prettl_pma.api.btr_permissions.get_permission_query_conditions",
}
#
# has_permission = {
# 	"Event": "frappe.desk.doctype.event.event.has_permission",
# }

# Document Events
# ---------------
# Hook on document methods and events

# doc_events = {
# 	"*": {
# 		"on_update": "method",
# 		"on_cancel": "method",
# 		"on_trash": "method"
# 	}
# }

# Scheduled Tasks
# ---------------

# scheduler_events = {
# 	"all": [
# 		"prettl_pma.tasks.all"
# 	],
# 	"daily": [
# 		"prettl_pma.tasks.daily"
# 	],
# 	"hourly": [
# 		"prettl_pma.tasks.hourly"
# 	],
# 	"weekly": [
# 		"prettl_pma.tasks.weekly"
# 	],
# 	"monthly": [
# 		"prettl_pma.tasks.monthly"
# 	],
# }

# Testing
# -------

# before_tests = "prettl_pma.install.before_tests"

# Extend DocType Class
# ------------------------------
#
# Specify custom mixins to extend the standard doctype controller.
# extend_doctype_class = {
# 	"Task": "prettl_pma.custom.task.CustomTaskMixin"
# }

# Overriding Methods
# ------------------------------
#
# override_whitelisted_methods = {
# 	"frappe.desk.doctype.event.event.get_events": "prettl_pma.event.get_events"
# }
#
# each overriding function accepts a `data` argument;
# generated from the base implementation of the doctype dashboard,
# along with any modifications made in other Frappe apps
# override_doctype_dashboards = {
# 	"Task": "prettl_pma.task.get_dashboard_data"
# }

# exempt linked doctypes from being automatically cancelled
#
# auto_cancel_exempted_doctypes = ["Auto Repeat"]

# Ignore links to specified DocTypes when deleting documents
# -----------------------------------------------------------

# ignore_links_on_delete = ["Communication", "ToDo"]

# Request Events
# ----------------
# before_request = ["prettl_pma.utils.before_request"]
# after_request = ["prettl_pma.utils.after_request"]

# Job Events
# ----------
# before_job = ["prettl_pma.utils.before_job"]
# after_job = ["prettl_pma.utils.after_job"]

# User Data Protection
# --------------------

# user_data_fields = [
# 	{
# 		"doctype": "{doctype_1}",
# 		"filter_by": "{filter_by}",
# 		"redact_fields": ["{field_1}", "{field_2}"],
# 		"partial": 1,
# 	},
# 	{
# 		"doctype": "{doctype_2}",
# 		"filter_by": "{filter_by}",
# 		"partial": 1,
# 	},
# 	{
# 		"doctype": "{doctype_3}",
# 		"strict": False,
# 	},
# 	{
# 		"doctype": "{doctype_4}"
# 	}
# ]

# Authentication and authorization
# --------------------------------

# auth_hooks = [
# 	"prettl_pma.auth.validate"
# ]

# Automatically update python controller files with type annotations for this app.
# export_python_type_annotations = True

# default_log_clearing_doctypes = {
# 	"Logging DocType Name": 30  # days to retain logs
# }

# Translation
# ------------
# List of apps whose translatable strings should be excluded from this app's translations.
# ignore_translatable_strings_from = []

