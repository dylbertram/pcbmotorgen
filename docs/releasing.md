# Releasing pcbmotorgen

The [desktop release workflow](../.github/workflows/release.yml) builds Windows
x64, Linux x64 and both Apple silicon and Intel macOS packages.

## Prepare the release

1. Set the same version in `Cargo.toml` and `app/desktop/package.json`.
   Tauri reads the version from `package.json`.
2. Run `cargo check --workspace` to refresh `Cargo.lock`. Commit and push the
   version changes and lockfile.
3. Use **Actions → Desktop release → Run workflow** to build test packages
   without creating a release. Test each installer on its target platform.

Keep the original updater key backed up securely. The repository secret
`TAURI_SIGNING_PRIVATE_KEY` must match the public key in
`app/desktop/src-tauri/tauri.conf.json`. Existing installations reject updates
signed with a different key.

## Publish

1. Push a matching annotated tag such as `v0.1.0` for the tested commit.
   GitHub Actions creates a draft after all four builds succeed.
2. Check the draft's release notes, installers and signatures. Verify that
   `latest.json` lists the correct version and links to the signed update
   for each platform.
3. Publish the draft as the latest stable release. Confirm that the
   [updater endpoint](https://github.com/dylbertram/pcbmotorgen/releases/latest/download/latest.json)
   serves the new manifest.
