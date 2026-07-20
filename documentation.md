# Template Editor — Official Documentation

Welcome to the Template Editor! This application is a local CMS designed to let you visually edit static HTML websites without having to touch the underlying code. 

This guide covers everything you need to know about how to use the software, what you can edit, and what the limitations are.

---

## 🚀 How to Use the Software

### 1. Open a Project
- Click the **Open Project** button in the top left corner.
- Select a local directory that contains your website's `.html` files. 
- The editor will automatically scan the folder and load the first HTML file it finds.

### 2. Navigate Between Pages
- Use the **File Switcher** dropdown in the top bar to seamlessly switch between different HTML pages (e.g., `index.html`, `about.html`, `contact.html`) within your project.

### 3. Select Mode vs. Interact Mode
At the top of the interface, you have two primary modes:
- **Interact Mode (Default):** The website behaves exactly like it does in a normal web browser. You can click links, trigger animations, scroll, and test out sliders.
- **Select Mode:** This is the editing mode. When active, hovering over the website will highlight editable elements with a purple border and a tag badge. Click on any highlighted element to open it in the editing panel.

### 4. Make Edits
- Once you click an element in Select Mode, the sidebar will change to show the appropriate editing fields for that element (Text, Image, Link, or Input).
- As you type or make changes in the sidebar, the live preview will update **instantly** so you can see exactly how it looks.

### 5. Undo and Save
- **Undo (↩):** If you make a mistake, you can use the Undo button to revert your recent changes one by one.
- **Update Website:** Once you are happy with your edits, click the "Update Website" button. The editor will surgically inject your changes back into your raw `.html` source files without breaking your existing formatting or code structure.

---

## ✏️ What You Can Edit (Supported Tags)

The editor is specifically designed to target content-heavy tags. When you click these, the editor will open the correct panel.

### 1. Text & Typography
When you click on these tags, you can edit their inner text. If an element has multiple text segments separated by line breaks or spans (like a title with a highlighted word), the editor will smartly give you separate input fields for each text segment.
- `<h1>`, `<h2>`, `<h3>`, `<h4>`, `<h5>`, `<h6>` (Headings)
- `<p>` (Paragraphs)
- `<span>` (Inline text)
- `<li>` (List items)
- `<label>` (Form labels)
- `<button>` (Button text)
- `<strong>`, `<b>`, `<em>`, `<u>`, `<small>`, `<mark>` (Formatting tags)

### 2. Images (`<img>`)
When you select an image, the Image Panel opens.
- **Change Image:** You can click "Choose Image" to browse your computer for a new image. The software will automatically copy the image into your project's `assets/` or `images/` folder and link it correctly.
- **Alt Text:** You can edit the `alt` text for SEO and accessibility.

### 3. Links (`<a>`)
When you select a hyperlink or a linked button, the Link Panel opens.
- **Text:** Edit the text displayed on the link.
- **URL (`href`):** Edit where the link points to (e.g., `https://google.com` or `contact.html`).

### 4. Forms & Inputs (`<input>`, `<textarea>`)
When you select a form field, the Input Panel opens.
- **Placeholder:** Edit the ghost text that appears when the input is empty.
- **Default Value:** Edit the default pre-filled text.

---

## 🚫 What You CANNOT Edit (Decorative & System Tags)

To prevent accidental breakage of the website's layout, styling, or functionality, certain tags are strictly ignored by the editor. You cannot click or edit these elements.

### 1. Icons & Vector Graphics
- `<i>` (Commonly used for FontAwesome or icon fonts)
- `<svg>`, `<path>`, `<circle>`, `<rect>`, `<polygon>`, `<line>`, `<polyline>`, `<ellipse>`, `<g>` (Inline vector graphics)

### 2. Structural & Formatting Elements
- `<br>` (Line breaks)
- `<hr>` (Horizontal rules)
- `<div>`, `<section>`, `<header>`, `<footer>`, `<nav>`, `<aside>` (You can edit the *text inside* these, but you cannot select the layout wrapper itself).

### 3. Media (Other than Images)
- `<video>`, `<audio>`, `<canvas>`
- `<iframe>`, `<object>`, `<source>`

### 4. System, Scripts & Styles
- `<script>`, `<style>`, `<link>`, `<meta>`, `<noscript>`

*Note on `<span>` tags: If a `<span>` contains only an icon (like an SVG or `<i>` tag) and no actual text, the editor will treat it as a "Decorative Wrapper" and will not make it editable.*

---

## 💡 Edge Cases & Smart Features

- **Dynamic Animations (e.g., AOS, Swiper):** Many modern websites use JavaScript to add wrapper `<div>`s or classes for animations when the page loads. The Template Editor's save engine is smart enough to strip away these temporary dynamic wrappers and find the original element in your source code to save the change accurately.
- **Zero-Width Spaces:** The editor automatically filters out hidden formatting characters (like zero-width spaces, carriage returns, and non-breaking spaces) so you won't be bothered by "empty" input fields in the sidebar.
