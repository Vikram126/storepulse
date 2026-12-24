import {
  GraphQLError,
  Kind,
  OperationTypeNode,
  type SelectionSetNode,
  type ValidationContext,
  type ValidationRule,
} from 'graphql';
import { PublicError } from './errors';

export const MAX_DEPTH = 5;
export const MAX_TOKENS = 500;
export const MAX_PAGE_SIZE = 50;
export const MAX_WEEKS = 26;

/** Refuses queries that are nested too deeply, including through fragments. */
export const depthLimit: ValidationRule = (context: ValidationContext) => {
  function depthOf(selectionSet: SelectionSetNode | undefined, openFragments: string[]): number {
    if (!selectionSet) return 0;
    const depths = selectionSet.selections.map((selection) => {
      if (selection.kind === Kind.FIELD) return 1 + depthOf(selection.selectionSet, openFragments);
      if (selection.kind === Kind.INLINE_FRAGMENT) return depthOf(selection.selectionSet, openFragments);
      const name = selection.name.value;
      // A fragment that includes itself is refused by another rule. Just don't loop here.
      if (openFragments.includes(name)) return 0;
      return depthOf(context.getFragment(name)?.selectionSet, [...openFragments, name]);
    });
    return Math.max(...depths);
  }

  return {
    OperationDefinition(node) {
      if (depthOf(node.selectionSet, []) > MAX_DEPTH) {
        context.reportError(new GraphQLError(`The query is nested more than ${MAX_DEPTH} levels deep.`));
      }
    },
  };
};

/** One change per call. Each one can start the warehouse, so a single call must not start fifty. */
export const oneMutation: ValidationRule = (context: ValidationContext) => ({
  OperationDefinition({ operation, selectionSet: { selections } }) {
    if (operation === OperationTypeNode.MUTATION && (selections.length !== 1 || selections[0].kind !== Kind.FIELD)) {
      context.reportError(new GraphQLError('Send one change at a time.'));
    }
  },
});

export interface PageArgs {
  first: number;
  after?: string | null;
}

/** Checks the page arguments. IDs of requests and audit rows are whole numbers. */
export function checkPage({ first, after }: PageArgs, idType: 'text' | 'number') {
  if (!Number.isInteger(first) || first < 1 || first > MAX_PAGE_SIZE) {
    throw new PublicError('BAD_INPUT', `"first" must be between 1 and ${MAX_PAGE_SIZE}.`);
  }
  if (after != null && idType === 'number' && !/^\d{1,18}$/.test(after)) {
    throw new PublicError('BAD_INPUT', '"after" must be a nextCursor from an earlier page.');
  }
  return { first, after: after ?? null };
}

/** Queries ask for one extra row, which shows whether there is another page. */
export function toPage<Row extends { id: unknown }>(rows: Row[], first: number) {
  const items = rows.slice(0, first);
  return { items, nextCursor: rows.length > first ? String(items[items.length - 1].id) : null };
}
