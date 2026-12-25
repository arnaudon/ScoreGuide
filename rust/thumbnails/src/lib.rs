//! `backend/app/thumbnails.py`'s `render()` in Rust, on the same PDFium library.

use std::sync::OnceLock;

use pdfium_render::prelude::*;

/// Rendered width in pixels (`THUMB_WIDTH`).
pub const THUMB_WIDTH: i32 = 240;
/// A page taller than this many widths is cut (`MAX_ASPECT`).
pub const MAX_ASPECT: i32 = 2;

static PDFIUM: OnceLock<Pdfium> = OnceLock::new();

/// Load PDFium from `path` (first call only; later calls do nothing).
pub fn init(path: &str) -> Result<(), String> {
    if PDFIUM.get().is_none() {
        let bindings = Pdfium::bind_to_library(path).map_err(|e| format!("{path}: {e}"))?;
        PDFIUM.get_or_init(|| Pdfium::new(bindings));
    }
    Ok(())
}

/// The PDF's first page as a small grayscale PNG, or `None` if it can't be read.
///
/// Panics if [`init`] has not succeeded.
pub fn render(data: &[u8]) -> Option<Vec<u8>> {
    let pdfium = PDFIUM.get().expect("init() first");
    let pdf = pdfium.load_pdf_from_byte_slice(data, None).ok()?;
    let page = pdf.pages().get(0).ok()?;
    let (w, h) = (
        f64::from(page.width().value),
        f64::from(page.height().value),
    );
    if w <= 0.0 || h <= 0.0 {
        return None;
    }
    // Same rounding as pypdfium2. The bitmap only holds the part that is kept,
    // so a very tall page never needs a very tall bitmap.
    let scale = f64::from(THUMB_WIDTH) / w;
    let width = (w * scale).ceil() as i32;
    let height = (h * scale).ceil() as i32;
    let kept = height.min(width * MAX_ASPECT);
    let mut bitmap = PdfBitmap::empty(width, kept, PdfBitmapFormat::Gray).ok()?;
    let config = PdfRenderConfig::new()
        .set_fixed_size(width, height)
        .set_format(PdfBitmapFormat::Gray)
        .set_reverse_byte_order(false)
        .use_grayscale_rendering(true);
    page.render_into_bitmap_with_config(&mut bitmap, &config)
        .ok()?;
    encode(&bitmap.as_raw_bytes(), width as usize, kept as usize)
}

fn encode(pixels: &[u8], width: usize, height: usize) -> Option<Vec<u8>> {
    // PDFium pads each row to a multiple of 4 bytes.
    let stride = pixels.len() / height;
    let rows: Vec<u8> = pixels
        .chunks_exact(stride)
        .flat_map(|row| &row[..width])
        .copied()
        .collect();
    let mut out = Vec::new();
    let mut encoder = png::Encoder::new(&mut out, width as u32, height as u32);
    encoder.set_color(png::ColorType::Grayscale);
    encoder.set_depth(png::BitDepth::Eight);
    encoder.set_compression(png::Compression::High);
    let mut writer = encoder.write_header().ok()?;
    writer.write_image_data(&rows).ok()?;
    writer.finish().ok()?;
    Some(out)
}

#[cfg(feature = "python")]
#[pyo3::pymodule]
mod scoreguide_thumbnails {
    use pyo3::exceptions::PyOSError;
    use pyo3::prelude::*;
    use pyo3::types::PyBytes;

    #[pyfunction]
    fn init(path: &str) -> PyResult<()> {
        super::init(path).map_err(PyOSError::new_err)
    }

    /// The interpreter lock stays held: pypdfium2 may share this PDFium, which
    /// is not thread-safe, and this crate's own lock doesn't cover its calls.
    #[pyfunction]
    fn render<'py>(py: Python<'py>, data: &[u8]) -> Option<Bound<'py, PyBytes>> {
        super::render(data).map(|png| PyBytes::new(py, &png))
    }
}
