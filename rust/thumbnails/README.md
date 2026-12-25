# Thumbnails in Rust (trial)

`render()` of `backend/app/thumbnails.py` in Rust, to compare the two languages.
Nothing in the app uses it.

It needs a PDFium library; the one installed with pypdfium2 works:

```bash
export PDFIUM_LIB=$(find "$PWD/../../.venv" -name libpdfium.so)
cargo test --release
cargo run --release --features server -- "$PDFIUM_LIB" 8101   # POST /thumbnail
cargo build --release --features python   # rename the .so to scoreguide_thumbnails.so to import it
```

PDFium is not thread-safe. The crate locks its own calls, but not those pypdfium2
makes in the same process.

## Results (cloud container, not the VPS)

Pixels are identical on every PDF tried (scan, engraved, rotated, tall, odd size).

| | Python | Rust |
|---|---|---|
| Scan, over HTTP, median of 300 | 49.5 ms | 23.2 ms |
| Memory of a thumbnail-only server after 300 requests | 122 MB | 9 MB |

Most of the time gap is Pillow's `optimize=True`: writing the scan's PNG takes 31.8 ms
with it and 5.3 ms without, for a file 2% larger.
