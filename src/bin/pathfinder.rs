use std::io::{self, Read};
fn main() {
    let args: Vec<_> = std::env::args().skip(1).collect();
    let boolean = args.as_slice() == ["--boolean"];
    let curves = args.as_slice() == ["--curves"];
    let geometry = args.as_slice() == ["--geometry"];
    if !args.is_empty() && !boolean && !curves && !geometry {
        eprintln!("usage: pathfinder [--boolean|--curves|--geometry]");
        std::process::exit(2);
    }
    let mut input = String::new();
    let limit = if boolean || curves || geometry {
        pathfinder_research::boolean::MAX_JSON_BYTES as u64 + 1
    } else {
        65537
    };
    if let Err(e) = io::stdin().take(limit).read_to_string(&mut input) {
        eprintln!("{e}");
        std::process::exit(2)
    }
    let result = if boolean {
        pathfinder_research::boolean::execute_json(&input)
    } else if curves {
        pathfinder_research::curves::execute_json(&input)
    } else if geometry {
        pathfinder_research::geometry::execute_json(&input)
    } else {
        pathfinder_research::analyze_json(&input)
    };
    match result {
        Ok(result) => println!("{result}"),
        Err(e) => {
            eprintln!("{e}");
            std::process::exit(2)
        }
    }
}
