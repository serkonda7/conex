# Conex UI style and design

## Forms and dialogs

Use `ModalFormActions` for standard submit and cancel rows in dialogs.
Keep actions in this order in both the DOM and the visible layout.

1. Primary action, such as **Save** or **Create**
2. Secondary submit, if any, such as **Create & Add Another**
3. **Cancel**
4. **Delete**, if available

Tab from the last input should reach the primary action. Avoid CSS `order`
and `row-reverse` so focus follows the visible order.

## Markdown text

Use `MarkdownEditor` from `client/src/components/markdown_editor.tsx` for long
Markdown texts and `Markdown` to show them. Pass `placeholders` for document
texts only: it adds the placeholder menu and fill-in fields.

## Hierarchical pickers

Use `Combobox` or `MultiCombobox` from `client/src/components/combobox.tsx`
for localized search and selection controls. Reuse the same option builder
in forms and filters so names, icons and context stay consistent.

- Use the item's name as `label`. Show ancestors as muted `detail`
  (e.g. `Building > Floor`). In summaries without detail, use the full path.
- Keep locations in tree order. When several sites appear, group by site
  and show the site in a second detail column.
- Keep the current selection visible even if the available options omit it.
  Use its last known name when available.

## Device assignment pickers

Start employee, desk, rack, shelf and replacement pickers on **Available**.
Include devices with no employee, rack, location or floor-plan placement.
A site alone is fine. **All devices** keeps the tenant and target restrictions.
Show the role icon, name, model and relevant context without internal row IDs.
Keep search text when switching tabs. In searchable lists, support arrow keys
and Enter, offer **Show all devices** for empty Available results, and keep
loaded rows visible when fetching or retrying another page.
Keep filters across tabs. Show their count beside **Filters** and let
**Reset** clear all editable filters. Apply filters before pagination.
Preselect the source role for replacements and rack mountability for U
placement and U-mounted replacements. Users can change or clear these defaults.
Host and cable pickers use their own eligibility rules.
