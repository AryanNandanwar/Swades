import { z } from "zod";
export declare const MedicationSchema: z.ZodObject<{
    name: z.ZodString;
    dose: z.ZodNullable<z.ZodString>;
    frequency: z.ZodNullable<z.ZodString>;
    route: z.ZodNullable<z.ZodString>;
}, z.core.$strip>;
export declare const DiagnosisSchema: z.ZodObject<{
    description: z.ZodString;
    icd10: z.ZodOptional<z.ZodString>;
}, z.core.$strip>;
export declare const VitalsSchema: z.ZodObject<{
    bp: z.ZodNullable<z.ZodString>;
    hr: z.ZodNullable<z.ZodNumber>;
    temp_f: z.ZodNullable<z.ZodNumber>;
    spo2: z.ZodNullable<z.ZodNumber>;
}, z.core.$strip>;
export declare const FollowUpSchema: z.ZodObject<{
    interval_days: z.ZodNullable<z.ZodNumber>;
    reason: z.ZodNullable<z.ZodString>;
}, z.core.$strip>;
export declare const ClinicalExtractionSchema: z.ZodObject<{
    chief_complaint: z.ZodString;
    vitals: z.ZodObject<{
        bp: z.ZodNullable<z.ZodString>;
        hr: z.ZodNullable<z.ZodNumber>;
        temp_f: z.ZodNullable<z.ZodNumber>;
        spo2: z.ZodNullable<z.ZodNumber>;
    }, z.core.$strip>;
    medications: z.ZodArray<z.ZodObject<{
        name: z.ZodString;
        dose: z.ZodNullable<z.ZodString>;
        frequency: z.ZodNullable<z.ZodString>;
        route: z.ZodNullable<z.ZodString>;
    }, z.core.$strip>>;
    diagnoses: z.ZodArray<z.ZodObject<{
        description: z.ZodString;
        icd10: z.ZodOptional<z.ZodString>;
    }, z.core.$strip>>;
    plan: z.ZodArray<z.ZodString>;
    follow_up: z.ZodObject<{
        interval_days: z.ZodNullable<z.ZodNumber>;
        reason: z.ZodNullable<z.ZodString>;
    }, z.core.$strip>;
}, z.core.$strip>;
export type ClinicalExtraction = z.infer<typeof ClinicalExtractionSchema>;
export type Medication = z.infer<typeof MedicationSchema>;
export type Diagnosis = z.infer<typeof DiagnosisSchema>;
export type Vitals = z.infer<typeof VitalsSchema>;
export type FollowUp = z.infer<typeof FollowUpSchema>;
//# sourceMappingURL=schema.d.ts.map