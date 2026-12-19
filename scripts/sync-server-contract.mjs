import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const artifactRoot = resolve(projectRoot, 'contracts/server')
const generatedPath = resolve(projectRoot, 'src/api/generated/server-api.ts')
const sourceMetadataPath = resolve(artifactRoot, 'source.json')
const openApiPath = resolve(artifactRoot, 'openapi.v1.json')
const fixturesPath = resolve(artifactRoot, 'fixtures.v1.json')

const lockedSource = Object.freeze({
  repository: 'contexta-server',
  commit: '03f99b0f9839db70362c51cfa57e58e699859545',
  openApiSha256: '1cee1ffce71798f8e565e03cb43745ce6e35ac42d1769fa04d0aff5f2b510bac',
  fixturesSha256: '4aa191fab0692993c83afd9594f52e39e6ec32ae6a0200b5e98016dc4ee626f4',
  clientApiVersion: '12.10.0',
  clientSchemaVersion: 'client-content.v2',
})

function sha256(content) {
  return createHash('sha256').update(content).digest('hex')
}

function readUtf8(path) {
  if (!existsSync(path))
    throw new Error(`Missing contract artifact: ${path}`)
  return readFileSync(path, 'utf8')
}

function assertHash(label, content, expected) {
  const actual = sha256(content)
  if (actual !== expected)
    throw new Error(`${label} hash mismatch: expected ${expected}, received ${actual}`)
}

function propertyName(value) {
  return /^[A-Z_$][\w$]*$/i.test(value) ? value : JSON.stringify(value)
}

function literal(value) {
  return value === null ? 'null' : JSON.stringify(value)
}

function schemaToType(schema) {
  if (!schema || typeof schema !== 'object')
    return 'unknown'
  if ('const' in schema)
    return literal(schema.const)
  if (Array.isArray(schema.enum))
    return schema.enum.map(literal).join(' | ') || 'never'
  if (Array.isArray(schema.oneOf))
    return schema.oneOf.map(schemaToType).join(' | ')
  if (Array.isArray(schema.anyOf))
    return schema.anyOf.map(schemaToType).join(' | ')
  if (Array.isArray(schema.allOf))
    return schema.allOf.map(schemaToType).join(' & ')
  if (Array.isArray(schema.type))
    return schema.type.map(type => schemaToType({ ...schema, type })).join(' | ')

  switch (schema.type) {
    case 'null':
      return 'null'
    case 'boolean':
      return 'boolean'
    case 'integer':
    case 'number':
      return 'number'
    case 'string':
      return 'string'
    case 'array':
      return `Array<${schemaToType(schema.items)}>`
    case 'object': {
      const properties = schema.properties ?? {}
      const required = new Set(schema.required ?? [])
      const members = Object.entries(properties).map(([name, value]) => (
        `    ${propertyName(name)}${required.has(name) ? '' : '?'}: ${schemaToType(value)}`
      ))
      if (schema.additionalProperties && schema.additionalProperties !== false) {
        const valueType = schema.additionalProperties === true
          ? 'unknown'
          : schemaToType(schema.additionalProperties)
        members.push(`    [key: string]: ${valueType}`)
      }
      return members.length ? `{\n${members.join('\n')}\n  }` : 'Record<string, never>'
    }
    default:
      return 'unknown'
  }
}

function parametersType(parameters, location) {
  const selected = (parameters ?? []).filter(parameter => parameter.in === location)
  if (!selected.length)
    return 'Record<string, never>'
  const members = selected.map(parameter => (
    `    ${propertyName(parameter.name)}${parameter.required ? '' : '?'}: ${schemaToType(parameter.schema)}`
  ))
  return `{\n${members.join('\n')}\n  }`
}

function successResponse(operation) {
  const entry = Object.entries(operation.responses ?? {})
    .filter(([status]) => /^2\d\d$/.test(status))
    .sort(([left], [right]) => Number(left) - Number(right))[0]
  if (!entry)
    return 'unknown'
  const schema = entry[1]?.content?.['application/json']?.schema
  return schemaToType(schema)
}

function requestBody(operation) {
  return schemaToType(operation.requestBody?.content?.['application/json']?.schema)
}

function generateTypes(openApiContent) {
  const document = JSON.parse(openApiContent)
  const operations = []
  const methods = ['get', 'post', 'put', 'patch', 'delete']

  for (const [path, pathItem] of Object.entries(document.paths ?? {})) {
    for (const method of methods) {
      const operation = pathItem[method]
      if (!operation)
        continue
      if (!operation.operationId)
        throw new Error(`${method.toUpperCase()} ${path} has no operationId`)
      const parameters = [...(pathItem.parameters ?? []), ...(operation.parameters ?? [])]
      operations.push({
        operationId: operation.operationId,
        method: method.toUpperCase(),
        path,
        pathParameters: parametersType(parameters, 'path'),
        query: parametersType(parameters, 'query'),
        body: requestBody(operation),
        response: successResponse(operation),
      })
    }
  }

  operations.sort((left, right) => left.operationId.localeCompare(right.operationId))
  const entries = operations.map(operation => `  ${propertyName(operation.operationId)}: {
    method: ${literal(operation.method)}
    path: ${literal(operation.path)}
    pathParameters: ${operation.pathParameters}
    query: ${operation.query}
    body: ${operation.body}
    response: ${operation.response}
  }`).join('\n')

  return `/* eslint-disable style/comma-dangle, style/indent, style/quote-props, style/quotes */
// Generated by scripts/sync-server-contract.mjs. Do not edit manually.

export const SERVER_API_SOURCE = ${JSON.stringify(lockedSource, null, 2)} as const

export interface ServerApiOperations {
${entries}
}

export type ServerOperationId = keyof ServerApiOperations
export type ServerOperationBody<Operation extends ServerOperationId>
  = ServerApiOperations[Operation]['body']
export type ServerOperationResponse<Operation extends ServerOperationId>
  = ServerApiOperations[Operation]['response']
export type ServerOperationPathParameters<Operation extends ServerOperationId>
  = ServerApiOperations[Operation]['pathParameters']
export type ServerOperationQuery<Operation extends ServerOperationId>
  = ServerApiOperations[Operation]['query']
`
}

function metadataContent() {
  return `${JSON.stringify(lockedSource, null, 2)}\n`
}

function assertEqual(path, expected) {
  const actual = readUtf8(path)
  if (actual !== expected)
    throw new Error(`Generated contract file has drifted: ${path}`)
}

const checkOnly = process.argv.includes('--check')
if (checkOnly) {
  const openApiContent = readUtf8(openApiPath)
  const fixturesContent = readUtf8(fixturesPath)
  assertHash('OpenAPI', openApiContent, lockedSource.openApiSha256)
  assertHash('fixtures', fixturesContent, lockedSource.fixturesSha256)
  assertEqual(sourceMetadataPath, metadataContent())
  assertEqual(generatedPath, generateTypes(openApiContent))
  console.log('Server contract artifacts and generated DTOs are current.')
}
else {
  const sourceFlag = process.argv.find(argument => argument.startsWith('--source-dir='))
  const defaultSource = resolve(projectRoot, '../contexta-server/docs/api')
  const sourceDirectory = resolve(
    sourceFlag?.slice('--source-dir='.length)
    || process.env.CONTEXTA_SERVER_CONTRACT_DIR
    || defaultSource,
  )
  const openApiContent = readUtf8(resolve(sourceDirectory, 'openapi.v1.json'))
  const fixturesContent = readUtf8(resolve(sourceDirectory, 'fixtures.v1.json'))
  assertHash('OpenAPI', openApiContent, lockedSource.openApiSha256)
  assertHash('fixtures', fixturesContent, lockedSource.fixturesSha256)

  mkdirSync(artifactRoot, { recursive: true })
  mkdirSync(dirname(generatedPath), { recursive: true })
  writeFileSync(openApiPath, openApiContent)
  writeFileSync(fixturesPath, fixturesContent)
  writeFileSync(sourceMetadataPath, metadataContent())
  writeFileSync(generatedPath, generateTypes(openApiContent))
  console.log(`Locked Server contract ${lockedSource.commit} (${lockedSource.openApiSha256}).`)
}
