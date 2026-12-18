use std::{
    fs,
    io::{self, Read, Write},
    path::Path,
};

pub fn read(path: &Path, limit: usize) -> Option<Vec<u8>> {
    if !path.symlink_metadata().ok()?.is_file() {
        return None;
    }
    let mut data = Vec::new();
    fs::File::open(path)
        .ok()?
        .take((limit as u64).saturating_add(1))
        .read_to_end(&mut data)
        .ok()?;
    (data.len() <= limit).then_some(data)
}

pub fn save(path: &Path, body: &[u8]) -> io::Result<()> {
    let dir = path.parent().ok_or(io::ErrorKind::InvalidInput)?;
    fs::create_dir_all(dir)?;
    let mut file = tempfile::NamedTempFile::new_in(dir)?;
    file.write_all(body)?;
    file.persist(path)?;
    Ok(())
}
