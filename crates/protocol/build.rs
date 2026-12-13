fn main() -> std::io::Result<()> {
    let schema = "../../proto/openweir/protocol/control.proto";
    println!("cargo:rerun-if-changed={schema}");
    prost_build::Config::new()
        .extern_path(
            ".openweir.control.v1.ValidateRequest",
            "crate::pb::ValidateRequest",
        )
        .compile_protos(&[schema], &["../../proto"])
}
