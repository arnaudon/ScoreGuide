//! Needs `PDFIUM_LIB`, the path of a libpdfium.so (see README.md).

use scoreguide_thumbnails::{THUMB_WIDTH, init, render};

const PDF: &[u8] = include_bytes!("../../../backend/tests/data/real_score.pdf");

#[test]
fn small_grayscale_png_or_none() {
    init(&std::env::var("PDFIUM_LIB").expect("set PDFIUM_LIB")).unwrap();
    let png = render(PDF).unwrap();
    let info = png::Decoder::new(std::io::Cursor::new(png))
        .read_info()
        .unwrap();
    assert_eq!(info.info().width, THUMB_WIDTH as u32);
    assert_eq!(info.info().color_type, png::ColorType::Grayscale);
    assert!(render(b"not a pdf").is_none());
}
