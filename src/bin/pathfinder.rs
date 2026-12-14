use std::io::{self, Read};
fn main() {
    let mut input = String::new();
    if let Err(e) = io::stdin().take(65537).read_to_string(&mut input) {
        eprintln!("{e}");
        std::process::exit(2)
    }
    match pathfinder_research::analyze_json(&input) {
        Ok(result) => println!("{result}"),
        Err(e) => {
            eprintln!("{e}");
            std::process::exit(2)
        }
    }
}
