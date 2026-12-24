import type { ErrorRequestHandler } from "express";
import multer from "multer";
import { ZodError } from "zod";
import { AppError } from "../errors/AppError.js";

export const errorHandler: ErrorRequestHandler = (error, _request, response, _next) => {
  if (error instanceof AppError) {
    return response.status(error.statusCode).json({
      message: error.message,
      details: error.details
    });
  }

  if (error instanceof multer.MulterError) {
    if (error.code === "LIMIT_FILE_SIZE") {
      return response.status(413).json({
        message: "Arquivo excede o tamanho maximo permitido"
      });
    }

    return response.status(400).json({
      message: `Erro no envio do arquivo: ${error.message}`
    });
  }

  if (error instanceof ZodError) {
    return response.status(400).json({
      message: "Erro de validacao",
      details: error.flatten()
    });
  }

  console.error(error);

  return response.status(500).json({
    message: "Erro interno do servidor"
  });
};
