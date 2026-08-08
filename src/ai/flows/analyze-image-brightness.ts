'use server';

/**
 * @fileOverview An AI flow to analyze the brightness of an image.
 *
 * - analyzeImageBrightness - A function that determines if an image is 'light' or 'dark'.
 * - AnalyzeImageBrightnessInput - The input type for the function.
 * - AnalyzeImageBrightnessOutput - The return type for the function.
 */

import {GoogleGenAI} from '@google/genai';
import {z} from 'zod';

const AnalyzeImageBrightnessInputSchema = z.object({
  photoDataUri: z
    .string()
    .describe(
      "A photo to analyze, as a data URI that must include a MIME type and use Base64 encoding. Expected format: 'data:<mimetype>;base64,<encoded_data>'."
    ),
});
export type AnalyzeImageBrightnessInput = z.infer<
  typeof AnalyzeImageBrightnessInputSchema
>;

const AnalyzeImageBrightnessOutputSchema = z.object({
  brightness: z
    .enum(['light', 'dark'])
    .describe("The overall brightness of the image, either 'light' or 'dark'."),
  reasoning: z
    .string()
    .describe('The AI reasoning for its brightness determination.'),
});
export type AnalyzeImageBrightnessOutput = z.infer<
  typeof AnalyzeImageBrightnessOutputSchema
>;

export async function analyzeImageBrightness(
  input: AnalyzeImageBrightnessInput
): Promise<AnalyzeImageBrightnessOutput | null> {
  try {
    return await analyzeImageBrightnessFlow(input);
  } catch (error) {
    console.warn('AI image brightness analysis failed, falling back to manual detection:', error);
    return null;
  }
}

const analyzeImageBrightnessFlow = async (
  input: AnalyzeImageBrightnessInput
): Promise<AnalyzeImageBrightnessOutput> => {
  const [, encodedImage] = input.photoDataUri.split(',', 2);
  const mimeType = input.photoDataUri.match(/^data:([^;]+);base64,/)?.[1];

  if (!encodedImage || !mimeType) {
    throw new Error('Invalid image data URI');
  }

  const client = new GoogleGenAI({apiKey: process.env.GOOGLE_GENAI_API_KEY});
  const response = await client.models.generateContent({
    model: 'gemini-2.5-flash',
    contents: [
      {
        role: 'user',
        parts: [
          {
            text: `Determine whether this image is predominantly light or dark.
Consider the entire image, including its subject and background. Return only valid JSON with
the shape {"brightness":"light"|"dark","reasoning":"..."}.`,
          },
          {inlineData: {data: encodedImage, mimeType}},
        ],
      },
    ],
    config: {
      responseMimeType: 'application/json',
    },
  });

  const parsed = AnalyzeImageBrightnessOutputSchema.safeParse(
    JSON.parse(response.text ?? '')
  );

  if (!parsed.success) {
    throw new Error('AI returned an invalid brightness response');
  }

  return parsed.data;
};
