//! Lossless chaining of an already constructed edge graph. Junctions
//! and paint discontinuities terminate chains; cycles are walked once.
//! This is a candidate materialization policy, not an Adobe equivalence claim.
use crate::boolean::Rgb;
use std::collections::BTreeMap;

pub(crate) fn trace<K: Ord + Copy>(edges: &[(K, K, Rgb)]) -> Vec<Vec<(usize, bool)>> {
    let mut graph = BTreeMap::<K, Vec<usize>>::new();
    for (i, (a, b, _)) in edges.iter().enumerate() {
        graph.entry(*a).or_default().push(i);
        graph.entry(*b).or_default().push(i);
    }
    let pass = |v: &[usize]| v.len() == 2 && v[0] != v[1] && edges[v[0]].2 == edges[v[1]].2;
    let mut used = vec![false; edges.len()];
    let mut result = Vec::new();
    let walk = |mut at: K, mut edge: usize, used: &mut [bool]| {
        let mut chain = Vec::new();
        loop {
            if used[edge] {
                break;
            }
            used[edge] = true;
            let (a, b, _) = edges[edge];
            let forward = a == at;
            chain.push((edge, forward));
            at = if forward { b } else { a };
            let incident = &graph[&at];
            if !pass(incident) {
                break;
            }
            edge = if incident[0] == edge {
                incident[1]
            } else {
                incident[0]
            };
        }
        chain
    };
    // Start at junctions, ends, and paint transitions first.
    for (&at, incident) in &graph {
        if pass(incident) {
            continue;
        }
        for &i in incident {
            if !used[i] {
                result.push(walk(at, i, &mut used));
            }
        }
    }
    // Remaining connected components are cycles.
    for (&at, incident) in &graph {
        for &i in incident {
            if !used[i] {
                result.push(walk(at, i, &mut used));
            }
        }
    }
    result
}
