# Conex UI style and design

## Forms and dialogs

Keep actions in this order in both the DOM and the visible layout.

1. Primary action, such as **Save** or **Create**
2. Secondary submit, if any, such as **Create & Add Another**
3. **Cancel**
4. **Delete**, if available

Tab from the last input should reach the primary action. Avoid CSS `order`
and `row-reverse` so focus follows the visible order.
