import type { Request, Response } from "express";
import { AppError } from "../../../shared/errors/AppError.js";
import { createContactSchema, listContactsSchema, updateContactSchema } from "../schemas/contactSchemas.js";
import { CreateContactService } from "../services/CreateContactService.js";
import { DeleteContactService } from "../services/DeleteContactService.js";
import { ExportContactsCsvService } from "../services/ExportContactsCsvService.js";
import { ListContactsService } from "../services/ListContactsService.js";
import { UpdateContactService } from "../services/UpdateContactService.js";
import { ContactRepository } from "../repositories/ContactRepository.js";

export class ContactController {
  async index(request: Request, response: Response): Promise<Response> {
    const filters = listContactsSchema.parse(request.query);
    const contacts = await new ListContactsService().execute(filters);
    return response.json(contacts);
  }

  async show(request: Request, response: Response): Promise<Response> {
    const contact = await new ContactRepository().findById(request.params.id);
    if (!contact) throw new AppError("Contato nao encontrado", 404);
    return response.json(contact);
  }

  async exportCsv(_request: Request, response: Response): Promise<Response> {
    const csv = await new ExportContactsCsvService().execute();
    response.setHeader("Content-Type", "text/csv; charset=utf-8");
    response.setHeader("Content-Disposition", "attachment; filename=\"contacts.csv\"");
    return response.send(csv);
  }

  async create(request: Request, response: Response): Promise<Response> {
    const input = createContactSchema.parse(request.body);
    const contact = await new CreateContactService().execute(input);
    return response.status(201).json(contact);
  }

  async update(request: Request, response: Response): Promise<Response> {
    const input = updateContactSchema.parse(request.body);
    const contact = await new UpdateContactService().execute(request.params.id, input);
    return response.json(contact);
  }

  async delete(request: Request, response: Response): Promise<Response> {
    await new DeleteContactService().execute(request.params.id);
    return response.status(204).send();
  }

  async deactivate(request: Request, response: Response): Promise<Response> {
    const contact = await new UpdateContactService().execute(request.params.id, { active: false });
    return response.json(contact);
  }
}
