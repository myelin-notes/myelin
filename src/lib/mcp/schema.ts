export function textSchema(
  properties: Record<string, unknown>,
  required: string[] = [],
) {
  return {
    type: 'object',
    properties,
    required,
    additionalProperties: false,
  };
}

export const NOTE_ID_PROPERTY = {
  type: 'string',
  description:
    'Canvas note id from search_notes, list_notes, or list_directory; titles are not accepted.',
};

export function positionProperties(subject: string): Record<string, unknown> {
  return {
    x: {
      type: 'number',
      description: `Canvas x of ${subject} in pixels.`,
    },
    y: {
      type: 'number',
      description: `Canvas y of ${subject} in pixels; y increases downward.`,
    },
  };
}
