use std::io::{self, Read};
fn main() {
    let args: Vec<_> = std::env::args().skip(1).collect();
    let boolean = args.as_slice() == ["--boolean"];
    let curves = args.as_slice() == ["--curves"];
    let geometry = args.as_slice() == ["--geometry"];
    let svg = args.as_slice() == ["--svg"];
    let raw_svg = args
        .first()
        .is_some_and(|v| v == "--svg-xml" || v == "--svg-document" || v == "--svg-appearance")
        && args.len() == 4;
    if !args.is_empty() && !boolean && !curves && !geometry && !svg && !raw_svg {
        eprintln!("usage: pathfinder [--boolean|--curves|--geometry|--svg] or pathfinder --svg-xml/--svg-document/--svg-appearance <operation> <grid|curves> <tolerance>");
        std::process::exit(2);
    }
    let mut input = String::new();
    let limit = if boolean || curves || geometry || svg || raw_svg {
        pathfinder_research::boolean::MAX_JSON_BYTES as u64 + 1
    } else {
        65537
    };
    if let Err(e) = io::stdin().take(limit).read_to_string(&mut input) {
        eprintln!("{e}");
        std::process::exit(2)
    }
    let result = if raw_svg {
        execute_raw_svg(input, &args)
    } else if boolean {
        pathfinder_research::boolean::execute_json(&input)
    } else if curves {
        pathfinder_research::curves::execute_json(&input)
    } else if svg {
        pathfinder_research::svg::execute_json(&input)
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
fn execute_raw_svg(input: String, args: &[String]) -> Result<String, String> {
    use pathfinder_research::svg::{self, Backend, SvgRequest};
    let operation = serde_json::from_value(serde_json::Value::String(args[1].clone()))
        .map_err(|e| e.to_string())?;
    let tolerance = args[3].parse::<f64>().map_err(|_| "invalid tolerance")?;
    let (backend, curve_tolerance, epsilon) = match args[2].as_str() {
        "grid" => (Backend::Grid, Some(tolerance), None),
        "curves" => (Backend::Curves, None, Some(tolerance)),
        _ => return Err("expected grid or curves backend".into()),
    };
    Ok(svg::execute(&SvgRequest {
        svg: input,
        document: args[0] != "--svg-xml",
        retain_appearance: args[0] == "--svg-appearance",
        fonts_base64: Vec::new(),
        default_font_family: None,
        operation,
        backend,
        grid_size: None,
        curve_tolerance,
        epsilon,
    })?
    .svg)
}
