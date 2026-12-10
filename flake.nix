{
  inputs.nixpkgs.url = "github:NixOS/nixpkgs/nixpkgs-unstable";

  outputs = { nixpkgs, ... }: {
    formatter = nixpkgs.lib.genAttrs [ "x86_64-linux" "aarch64-darwin" ] (
      system:
      let
        pkgs = nixpkgs.legacyPackages.${system};
      in
      pkgs.writeShellApplication {
        name = "treefmt";
        runtimeInputs = with pkgs; [
          treefmt
          nixfmt
          prettier
          ruff
          shfmt
          taplo
        ];
        text = ''
          exec treefmt "$@"
        '';
      }
    );
  };
}
