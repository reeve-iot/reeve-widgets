# Security policy

## Supported versions

Only the latest published version of each widget receives fixes.

## Reporting a vulnerability

Report privately through GitHub private vulnerability reporting: open the repository's Security tab and choose
"Report a vulnerability". Do not open a public issue, and do not include a working exploit in the first message.
Expect an acknowledgement within a week and an assessment within two.

## What to keep in mind

A widget is a static script bundle. Reeve runs it in an iframe with `sandbox="allow-scripts"` and without
`allow-same-origin`, under a content security policy that allows only the widget's own scripts and inline styles.
The widget never receives the user's session or token and talks to the host only through the Widget SDK.

- The host bridge checks every subscription and every action against the devices bound to that widget instance. A
  widget cannot read or control any other device.
- What a widget can reach is decided per viewer: the bridge acts with the viewer's own session.
- Writes to critical capabilities wait for a confirmation in the host, in addition to any confirmation the widget
  shows itself.
- Widget text reaches the page through `textContent`, never as HTML.

A vulnerability that lets a widget escape its sandbox, reach an unbound device or act without the viewer's
permission is a Reeve issue. Report it privately to [reeve-iot/reeve](https://github.com/reeve-iot/reeve) the same
way. A widget here that misreports a safety state, such as an alarm or a smoke detector, is in scope for this
repository.
