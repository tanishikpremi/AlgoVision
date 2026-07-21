/**
 * js/algorithms/bubbleSort.js
 *
 * Pure algorithm logic — zero knowledge of DOM, D3, or GSAP.
 *
 * This is a generator function. Every time the outer loop makes a meaningful
 * decision (compare two elements, or swap them), it `yield`s a plain-object
 * "step descriptor" that describes *what happened*, not *how to draw it*.
 *
 * The visualizer layer consumes those descriptors and decides how to render them.
 *
 * Step descriptor shape:
 * {
 *   type   : 'compare' | 'swap' | 'sorted' | 'done',
 *   i      : number,          // primary index
 *   j      : number,          // secondary index (undefined for 'sorted'/'done')
 *   array  : number[],        // snapshot of the full array at this moment
 * }
 */

/**
 * @param {number[]} inputArray  — The array to sort. We work on a defensive copy.
 * @yields {{ type: string, i: number, j: number|undefined, array: number[] }}
 */
export function* bubbleSortGenerator(inputArray) {
  const arr = [...inputArray]; // defensive copy — never mutate the caller's array
  const n = arr.length;

  for (let i = 0; i < n - 1; i++) {
    for (let j = 0; j < n - i - 1; j++) {
      // Step 1 — announce that we are COMPARING indices j and j+1
      yield {
        type: 'compare',
        i: j,
        j: j + 1,
        array: [...arr],
        line: 3, // lines up with the comparison if (arr[j] > arr[j+1])
      };

      if (arr[j] > arr[j + 1]) {
        // Step 2 — announce that we are SWAPPING
        [arr[j], arr[j + 1]] = [arr[j + 1], arr[j]];

        yield {
          type: 'swap',
          i: j,
          j: j + 1,
          array: [...arr], // snapshot AFTER the swap so the visualizer knows the new heights
          line: 5, // lines up with the swap code block
        };
      }
    }

    // The element that just "bubbled up" to position (n-1-i) is permanently sorted
    yield {
      type: 'sorted',
      i: n - 1 - i,
      array: [...arr],
      line: 1, // outer loop bubbled
    };
  }

  // Mark index 0 as sorted too (it's the last remaining element)
  yield {
    type: 'sorted',
    i: 0,
    array: [...arr],
    line: 1,
  };

  // Signal that the algorithm is fully complete
  yield {
    type: 'done',
    array: [...arr],
    line: 0,
  };
}

