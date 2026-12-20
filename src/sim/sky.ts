import { compileField, type Board, type Field } from './field.ts';
import { makeBoard } from './gen.ts';
import { BOARDS } from './rules.ts';

/** A sky is three boards. It is fully described by three board seeds. */
export interface Sky {
  id: string;
  seeds: readonly number[];
  boards: Board[];
  field: Field;
}

export function makeSky(id: string, seeds: readonly number[]): Sky {
  const boards: Board[] = [];
  for (let k = 0; k < BOARDS; k++) {
    const b = makeBoard(seeds[k]!, k);
    if (!b) throw new Error(`sky ${id}: board seed ${seeds[k]} does not build`);
    boards.push(b);
  }
  return { id, seeds, boards, field: compileField(boards, true) };
}
