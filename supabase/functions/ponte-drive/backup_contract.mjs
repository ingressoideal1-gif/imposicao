export class PermanentBackupRefusal extends Error {
  constructor(message) {
    super(message);
    this.status = 422;
  }
}

export const isCorelNative = identity => identity.kind === 'native' && identity.document.endsWith('-coreldraw');
export const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);
export const isSha256 = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);

const allowedFields = ['models', 'reference', 'editor'];
const traceFields = [...allowedFields, 'sources', 'export_hashes', 'blank_models'];

function validFaces(value, modelIds, validValue) {
  return isObject(value) && Object.entries(value).every(([model, faces]) =>
    modelIds.has(model) && isObject(faces) && Object.entries(faces).every(([face, file]) =>
      (face === 'front' || face === 'back') && validValue(file)));
}

export function validateNativeMetadata(identity, metadata, { localOnly = false } = {}) {
  if (!isObject(metadata)) throw new PermanentBackupRefusal('Metadados do backup invalidos.');
  const corel = isCorelNative(identity);
  const fields = corel ? allowedFields : traceFields;
  if (Object.keys(metadata).some(key => !fields.includes(key) && !(corel && localOnly && key === 'native_local')))
    throw new PermanentBackupRefusal('Metadados desconhecidos.');
  if (corel ? metadata.editor !== 'coreldraw' : metadata.editor && metadata.editor !== 'tracedraw')
    throw new PermanentBackupRefusal('Editor do nativo divergente.');

  const modelIds = new Set(Array.isArray(metadata.models) ? metadata.models.map(row => String(row?.id)) : []);
  if ('sources' in metadata && !validFaces(metadata.sources, modelIds, value => value === null || typeof value === 'string'))
    throw new PermanentBackupRefusal('Origens da arte TraceDraw invalidas.');
  if ('export_hashes' in metadata && !validFaces(metadata.export_hashes, modelIds, isSha256))
    throw new PermanentBackupRefusal('Hashes de exportacao TraceDraw invalidos.');
  if ('blank_models' in metadata && (!Array.isArray(metadata.blank_models) ||
      metadata.blank_models.some(model => !modelIds.has(String(model)))))
    throw new PermanentBackupRefusal('Modelos em branco do TraceDraw invalidos.');
}
