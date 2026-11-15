# Design Principles

The colleague's frontend is pending. These principles guide later review and integration without presuming its current visual or interaction design.

- Preserve existing frontend behavior, terminology, workflows, and design conventions when the repository arrives. Avoid an unnecessary redesign.
- Keep web and mobile interactions appropriate to their form factors while maintaining product identity and shared design-system tokens where practical.
- Design for fast, clear POS workflows: readable prices and totals, clear item/status feedback, predictable actions, and deliberate confirmation for consequential operations. Validate these needs with product owners rather than inventing workflows.
- Support responsive layouts and varied phone screen sizes, orientation, text scaling, and safe areas.
- Include accessible labels, contrast, touch target sizing, keyboard/screen-reader navigation, and non-color status cues.
- Make loading, empty, error, network loss, and offline states explicit if those states are part of the confirmed behavior.
- Keep camera, scanner and peripheral status understandable without letting hardware details dominate routine user flows.
- Reuse the existing design system where present; document significant deviations and decisions.
