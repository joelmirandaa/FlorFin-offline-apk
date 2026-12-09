/**
 * Erros com mensagem pronta para o usuário, no mesmo formato da versão web (status HTTP, mensagem e campos),
 * para as telas continuarem tratando tudo do mesmo jeito.
 */

export class LocalApiError extends Error {
  readonly status: number
  readonly fields: Record<string, string>

  constructor(status: number, message: string, fields: Record<string, string> = {}) {
    super(message)
    this.status = status
    this.fields = fields
  }
}

/** Registro não encontrado (404). */
export class NotFoundError extends LocalApiError {
  constructor(message: string) {
    super(404, message)
  }
}

/** Violação de uma regra de negócio (422). */
export class BusinessError extends LocalApiError {
  constructor(message: string) {
    super(422, message)
  }
}

/** Campos inválidos no formulário (400). */
export class ValidationError extends LocalApiError {
  constructor(fields: Record<string, string>) {
    super(400, 'Confira os campos destacados.', fields)
  }
}

/** Requisição malformada: tipo errado, data ou opção inexistente (400). */
export class BadRequestError extends LocalApiError {
  constructor() {
    super(400, 'Requisição inválida.')
  }
}
