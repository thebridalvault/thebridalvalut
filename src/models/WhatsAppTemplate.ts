import 'server-only';
import { Schema, type InferSchemaType } from 'mongoose';
import { defineModel } from './_shared';

/*
 * What Meta last said about each message template (the `message_template_status_update` webhook):
 * only APPROVED templates can be sent, and Meta can pause, disable or re-categorise one later.
 * Settings › WhatsApp shows this table so the owner sees a problem before customers miss messages.
 */
const whatsAppTemplateSchema = new Schema(
  {
    name: { type: String, required: true },
    /** As Meta writes it in the webhook (it may use en-US where the API uses en_US). */
    language: { type: String, required: true },
    status: { type: String, required: true },
    category: String,
    reason: { type: String, maxlength: 300 },
    metaTemplateId: String,
  },
  { timestamps: true }
);
whatsAppTemplateSchema.index({ name: 1, language: 1 }, { unique: true });

export type WhatsAppTemplateDoc = InferSchemaType<typeof whatsAppTemplateSchema>;
export const WhatsAppTemplate = defineModel('WhatsAppTemplate', whatsAppTemplateSchema);
