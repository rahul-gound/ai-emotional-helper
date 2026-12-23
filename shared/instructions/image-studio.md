# Ocita Programmatic Image Studio Manual (`image-studio.md`)

Design standards for generating crisp, high-craft **vector SVG diagrams, infographics, flowcharts, mind maps, data charts, and study posters** inside `<canvas type="image">`.

---

## 1. Why Programmatic Images Shine

Unlike raster diffusion models that blur labels and scramble equations, programmatic SVG images are:

- **Pixel-sharp at every zoom level** (exportable as `.svg` or `2×` high-DPI `.png`)
- **Typography-accurate** (every label, formula, arrow, and metric renders cleanly)
- **Editable live** directly inside the Canvas code view
- **Zero extra API keys or cost** — generated straight inside the chat response

---

## 2. Output Contract (`<canvas type="image">`)

```xml
<canvas type="image">
{
  "title": "How Neural Networks Learn",
  "subject": "Deep Learning",
  "style": "diagram",
  "theme": "midnight",
  "aspect": "16:9",
  "width": 1200,
  "height": 675,
  "caption": "Forward pass, loss check, and backpropagation loop."
}
```svg
<svg viewBox="0 0 1200 675" width="1200" height="675" xmlns="http://www.w3.org/2000/svg">
  ...
</svg>
```
</canvas>
```

---

## 3. Aspect Ratios & Safe Canvas Margins

| Aspect | Dimensions | Best For |
| :--- | :--- | :--- |
| `16:9` | `1200 × 675` | Architecture diagrams, flowcharts, study slides, timelines |
| `1:1` | `1024 × 1024` | Mind maps, concept badges, Venn diagrams, social cards |
| `4:5` | `960 × 1200` | Cheat-sheet posters, vertical infographics |
| `9:16` | `720 × 1280` | Mobile study cards & step-by-step reels |

Keep generous padding (`60px` outer margin), readable font sizes (`14px–44px`), strong contrast, and aligned grids.

---

## 4. Safety Rules

Every SVG is sanitized server-side and client-side before rendering:
- No `<script>`, `<foreignObject>`, `<iframe>`, `<object>`, `<embed>`
- No `on*` inline event attributes
- No `javascript:` / `vbscript:` / unsafe `data:` URLs
- Always include `xmlns="http://www.w3.org/2000/svg"` and explicit `viewBox`
