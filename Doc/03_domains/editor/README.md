# Editor Architecture & Asset Binding

## Stage 3: Decoupled Pivot Lookup & Art ID vs Icon Separation
- Decouples anchor/pivot lookups (`*_n`) from SVG rendering so mock-up art never blocks simulation or pathing.
- Distinct separation of `Art Id` and `Icon` fields for all items, blocks, and weapons in catalog and editor forms.
