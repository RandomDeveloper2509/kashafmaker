import { describe, expect, it } from "vitest";
import { parseVisaFields } from "./parse-fields";

const SAMPLE_EVISA = `
Kingdom of Saudi Arabia
Ministry of Foreign Affairs
Visa No. 9988776655 Date of Issue 01/02/2026
Valid until 01/08/2026 Duration of Stay 90
Passport No. 12AB34567 Place of issue Paris
Name ALEXANDRE MARTIN
Nationality France Birth Date 12/03/1990
Type Of Visa Tourism Visit Entry Type Single
Application No. 555444333
`;

describe("parseVisaFields", () => {
  it("extracts the four labeled English fields and ignores other identifiers", () => {
    const result = parseVisaFields({ text: SAMPLE_EVISA });
    expect(result.fullName).toBe("ALEXANDRE MARTIN");
    expect(result.passportNumber).toBe("12AB34567");
    expect(result.nationality).toBe("France");
    expect(result.visaType).toBe("Tourism Visit");
    expect(result.passportNumber).not.toContain("9988776655");
    expect(result.passportNumber).not.toContain("555444333");
    expect(result.fields.fullName.status).toBe("ok");
    expect(result.fields.passportNumber.status).toBe("ok");
  });

  it("reads Arabic labels and maps a known Arabic nationality to English", () => {
    const result = parseVisaFields({
      text: `
        رقم جواز السفر 12AB34567
        الاسم ALEXANDRE MARTIN
        الجنسية فرنسا
        نوع التأشيرة Tourism Visit
      `,
    });
    expect(result.fullName).toBe("ALEXANDRE MARTIN");
    expect(result.passportNumber).toBe("12AB34567");
    expect(result.nationality).toBe("France");
    expect(result.visaType).toBe("Tourism Visit");
  });

  it("does not treat Visa No. or Application No. as a passport number", () => {
    const result = parseVisaFields({
      text: `
        Visa No. 9988776655
        Application No. APP009988
        Name JANE DOE
        Nationality France
        Type Of Visa Tourism Visit
      `,
    });
    expect(result.passportNumber).toBe("");
    expect(result.fields.passportNumber.status).toBe("missing");
    expect(result.fullName).toBe("JANE DOE");
  });

  it("does not copy Entry Type into visa type", () => {
    const result = parseVisaFields({
      text: `
        Name JANE DOE
        Passport No. 12AB34567
        Nationality France
        Type Of Visa Single
        Entry Type Single
      `,
    });
    expect(result.visaType).toBe("");
    expect(result.fields.visaType.status).toBe("needs_review");
  });

  it("leaves missing fields blank", () => {
    const result = parseVisaFields({
      text: `
        Name JANE DOE
        Visa No. 111
      `,
    });
    expect(result.fullName).toBe("JANE DOE");
    expect(result.passportNumber).toBe("");
    expect(result.nationality).toBe("");
    expect(result.visaType).toBe("");
  });

  it("flags OCR passport numbers that contain ambiguous characters instead of guessing", () => {
    const result = parseVisaFields({
      text: `
        Name JANE DOE
        Passport No. O1234567
        Nationality France
        Type Of Visa Tourism Visit
      `,
      fromOcr: true,
    });
    expect(result.passportNumber).toBe("O1234567");
    expect(result.fields.passportNumber.status).toBe("needs_review");
    expect(result.fields.passportNumber.warning).toMatch(/O\/0|I\/1/);
  });

  it("does not use embassy or country headings as the passenger name", () => {
    const result = parseVisaFields({
      text: `
        Name Kingdom of Saudi Arabia
        Passport No. 12AB34567
        Nationality France
        Type Of Visa Tourism Visit
      `,
    });
    expect(result.fullName).toBe("");
    expect(result.fields.fullName.status).toBe("missing");
  });

  it("does not treat a country name as a document ID", () => {
    const result = parseVisaFields({
      text: `
        Name JANE DOE
        Passport No. 12AB34567
        Nationality France
        Type Of Visa Tourism Visit
      `,
    });
    expect(result.nationality).toBe("France");
    expect(result.fields.nationality.status).toBe("ok");
  });

  it("does not infer nationality from Country of Birth", () => {
    const result = parseVisaFields({
      text: `
        Name JANE DOE
        Passport No. 12AB34567
        Country of Birth France
        Type Of Visa Tourism Visit
      `,
    });
    expect(result.nationality).toBe("");
  });

  it("keeps English nationality when Arabic is also printed", () => {
    const result = parseVisaFields({
      text: `
        Name JANE DOE
        Passport No. 12AB34567
        Nationality France الجنسية فرنسا
        Type Of Visa Tourism Visit
      `,
    });
    expect(result.nationality).toBe("France");
  });

  it("reads a Saudi eVisa row where Arabic sits beside the English value", () => {
    const result = parseVisaFields({
      text: `
        Visa No. 9988776655 رقم التأشيرة
        Date of Issue 16/01/2024 صالحة اعتبارا من
        Passport No. 12AB34567 رقم جواز السفر
        Place of issue Saudi Digital Embassy - السفارة السعودية الرقمية مصدر التأشيرة
        Name ALEXANDRE MARTIN الاسم
        Nationality France - فرنسا الجنسية
        Birth Date 12/03/1990 تاريخ الميلاد
        Type Of Visa Tourism Visit - زيارة سياحة نوع التأشيرة
        Entry Type Multiple - متعددة عدد مرات الدخول
        Application No. 555444333 رقم الطلب
      `,
    });
    expect(result.fullName).toBe("ALEXANDRE MARTIN");
    expect(result.passportNumber).toBe("12AB34567");
    expect(result.nationality).toBe("France");
    expect(result.visaType).toBe("Tourism Visit");
    expect(result.nationality).not.toMatch(/فرنسا/);
    expect(result.visaType).not.toMatch(/زيارة|Entry|Multiple|متعددة/);
  });

  it("still finds Passport No. when the Arabic label is printed before the number", () => {
    const result = parseVisaFields({
      text: `
        Name JANE DOE
        Passport No. رقم جواز السفر 12AB34567
        Nationality France - فرنسا
        Type Of Visa Tourism Visit - زيارة سياحة
        Entry Type Multiple
      `,
    });
    expect(result.passportNumber).toBe("12AB34567");
    expect(result.nationality).toBe("France");
    expect(result.visaType).toBe("Tourism Visit");
  });

  it("uses the center-column passport token and ignores the Arabic passport label", () => {
    const result = parseVisaFields({
      tokens: [
        { text: "Passport", x: 10, y: 40, width: 50, height: 10 },
        { text: "No.", x: 62, y: 40, width: 20, height: 10 },
        { text: "12AB34567", x: 200, y: 40, width: 70, height: 10 },
        { text: "رقم", x: 400, y: 40, width: 24, height: 10 },
        { text: "جواز", x: 428, y: 40, width: 28, height: 10 },
        { text: "السفر", x: 460, y: 40, width: 32, height: 10 },
        { text: "Name", x: 10, y: 60, width: 40, height: 10 },
        { text: "JANE", x: 200, y: 60, width: 40, height: 10 },
        { text: "DOE", x: 244, y: 60, width: 30, height: 10 },
        { text: "الاسم", x: 430, y: 60, width: 40, height: 10 },
        { text: "Nationality", x: 10, y: 80, width: 70, height: 10 },
        { text: "France", x: 200, y: 80, width: 40, height: 10 },
        { text: "-", x: 244, y: 80, width: 8, height: 10 },
        { text: "فرنسا", x: 256, y: 80, width: 36, height: 10 },
        { text: "الجنسية", x: 420, y: 80, width: 50, height: 10 },
        { text: "Type", x: 10, y: 100, width: 30, height: 10 },
        { text: "Of", x: 42, y: 100, width: 16, height: 10 },
        { text: "Visa", x: 60, y: 100, width: 30, height: 10 },
        { text: "Tourism", x: 200, y: 100, width: 50, height: 10 },
        { text: "Visit", x: 254, y: 100, width: 30, height: 10 },
        { text: "-", x: 288, y: 100, width: 8, height: 10 },
        { text: "زيارة", x: 300, y: 100, width: 30, height: 10 },
        { text: "سياحة", x: 334, y: 100, width: 30, height: 10 },
        { text: "نوع", x: 400, y: 100, width: 24, height: 10 },
        { text: "التأشيرة", x: 428, y: 100, width: 50, height: 10 },
        { text: "Entry", x: 10, y: 120, width: 36, height: 10 },
        { text: "Type", x: 50, y: 120, width: 30, height: 10 },
        { text: "Multiple", x: 200, y: 120, width: 50, height: 10 },
        { text: "متعددة", x: 256, y: 120, width: 40, height: 10 },
        { text: "عدد", x: 400, y: 120, width: 24, height: 10 },
        { text: "مرات", x: 428, y: 120, width: 28, height: 10 },
        { text: "الدخول", x: 460, y: 120, width: 36, height: 10 },
      ],
    });
    expect(result.fullName).toBe("JANE DOE");
    expect(result.passportNumber).toBe("12AB34567");
    expect(result.nationality).toBe("France");
    expect(result.visaType).toBe("Tourism Visit");
  });

  it("uses token positions when line text is jumbled", () => {
    const result = parseVisaFields({
      tokens: [
        { text: "Passport", x: 10, y: 40, width: 50, height: 10 },
        { text: "No.", x: 62, y: 40, width: 20, height: 10 },
        { text: "12AB34567", x: 90, y: 40, width: 70, height: 10 },
        { text: "Name", x: 10, y: 60, width: 40, height: 10 },
        { text: "JANE", x: 60, y: 60, width: 40, height: 10 },
        { text: "DOE", x: 104, y: 60, width: 30, height: 10 },
        { text: "Nationality", x: 10, y: 80, width: 70, height: 10 },
        { text: "France", x: 90, y: 80, width: 40, height: 10 },
        { text: "Type", x: 10, y: 100, width: 30, height: 10 },
        { text: "Of", x: 42, y: 100, width: 16, height: 10 },
        { text: "Visa", x: 60, y: 100, width: 30, height: 10 },
        { text: "Tourism", x: 100, y: 100, width: 50, height: 10 },
        { text: "Visit", x: 154, y: 100, width: 30, height: 10 },
      ],
    });
    expect(result.fullName).toBe("JANE DOE");
    expect(result.passportNumber).toBe("12AB34567");
    expect(result.nationality).toBe("France");
    expect(result.visaType).toBe("Tourism Visit");
  });

  it("strips 'the' when attached or adjacent to passenger name", () => {
    const cases = [
      "Name ALEXANDRE MARTIN the\nPassport No. 12AB34567\nNationality France\nType Of Visa Tourism Visit",
      "Name The ALEXANDRE MARTIN\nPassport No. 12AB34567\nNationality France\nType Of Visa Tourism Visit",
      "Name of the Passenger: ALEXANDRE MARTIN\nPassport No. 12AB34567\nNationality France\nType Of Visa Tourism Visit",
      "Name ALEXANDRE MARTIN The Sponsor\nPassport No. 12AB34567\nNationality France\nType Of Visa Tourism Visit",
    ];
    for (const text of cases) {
      const result = parseVisaFields({ text });
      expect(result.fullName).toBe("ALEXANDRE MARTIN");
      expect(result.fullName).not.toContain("the");
      expect(result.fullName).not.toContain("The");
    }
  });

  it("extracts passenger fields accurately from MRZ lines", () => {
    const text = `
      KINGDOM OF SAUDI ARABIA
      VISA
      V<SAUAL<OTAIBI<<MOHAMMED<KHALID<<<<<<<<<<<<<
      A123456782SAU9001015M2501018<<<<<<<<<<<<<<04
    `;
    const result = parseVisaFields({ text, fromOcr: true });
    expect(result.fullName).toBe("MOHAMMED KHALID AL OTAIBI");
    expect(result.passportNumber).toBe("A12345678");
    expect(result.nationality).toBe("Saudi Arabia");
  });

  it("extracts Arab and international nationalities properly", () => {
    const cases = [
      { text: "الاسم محمد علي\nالجنسية سوري\nرقم الجواز N1234567\nنوع التأشيرة عمرة", nationality: "Syria", visaType: "Umrah" },
      { text: "الاسم احمد يوسف\nالجنسية يمني\nرقم الجواز 01234567\nنوع التأشيرة زيارة سياحة", nationality: "Yemen", visaType: "Tourism Visit" },
      { text: "الاسم عمر عثمان\nالجنسية سوداني\nرقم الجواز P9876543\nنوع التأشيرة حج", nationality: "Sudan", visaType: "Hajj" },
    ];
    for (const c of cases) {
      const result = parseVisaFields({ text: c.text });
      expect(result.nationality).toBe(c.nationality);
      expect(result.visaType).toBe(c.visaType);
    }
  });

  it("does not leak Umrah Office or company names into visa type", () => {
    const text = `
      Type of Visa: Umrah
      Umrah Office: Holy Journey
      The Name: AHMAD HASSAN
      Passport No: K12345678
      Nationality: Pakistan
    `;
    const result = parseVisaFields({ text });
    expect(result.visaType).toBe("Umrah");
    expect(result.fullName).toBe("AHMAD HASSAN");
    expect(result.fullName).not.toContain("The");
    expect(result.fullName).not.toContain("the");
    expect(result.passportNumber).toBe("K12345678");
  });

  it("handles thename label and strips the prefix", () => {
    const text = `
      thename: MOHAMMED ALI
      Passport Number: B9876543
      Nationality: Egypt
      Visa Class: Umrah
      Office: Holy Journey
    `;
    const result = parseVisaFields({ text });
    expect(result.fullName).toBe("MOHAMMED ALI");
    expect(result.visaType).toBe("Umrah");
  });

  it("never accepts nationality or country as full name and extracts real name from MRZ or document", () => {
    const text = `
      Kingdom of Saudi Arabia
      Ministry of Foreign Affairs
      Name:
      United Kingdom - بريطانيا
      Passport No: 12345678
      Visa Type: Umrah
      P<GBRDOE<<JOHN<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<
      1234567890GBR8001011M2501011<<<<<<<<<<<<<<02
    `;
    const result = parseVisaFields({ text });
    expect(result.fullName).toBe("JOHN DOE");
    expect(result.fullName).not.toContain("United Kingdom");
    expect(result.nationality).toBe("United Kingdom");
    expect(result.passportNumber).toBe("12345678");
  });

  it("rejects country name from being passenger name even without MRZ", () => {
    const text = `
      Name: United Kingdom -
      Nationality: United Kingdom
      Passport No: 12345678
      Visa Type: Umrah
    `;
    const result = parseVisaFields({ text });
    expect(result.fullName).toBe("");
    expect(result.fields.fullName.status).toBe("missing");
    expect(result.nationality).toBe("United Kingdom");
  });

  it("uses Iqamah number in passportNumber field when scanning an Iqamah without passport number", () => {
    const text = `
      Resident Identity - هوية مقيم
      Name: TARIQ MAHMOOD
      Nationality: Pakistan
      Iqama No: 2456789012
    `;
    const result = parseVisaFields({ text });
    expect(result.fullName).toBe("TARIQ MAHMOOD");
    expect(result.nationality).toBe("Pakistan");
    expect(result.passportNumber).toBe("2456789012");
    expect(result.visaType).toBe("Work");
  });

  it("extracts Arabic-digit Iqamah number into passportNumber when no passport is present", () => {
    const text = `
      هوية مقيم
      الاسم: KHALID AHMED
      الجنسية: مصر
      رقم الإقامة: ٢٤٩٨٧٦٥٤٣٢
    `;
    const result = parseVisaFields({ text });
    expect(result.fullName).toBe("KHALID AHMED");
    expect(result.nationality).toBe("Egypt");
    expect(result.passportNumber).toBe("2498765432");
    expect(result.visaType).toBe("Work");
  });

  it("prefers Passport No. over Iqama/ID No. when both are present", () => {
    const text = `
      Name: TARIQ MAHMOOD
      Passport No: AB1234567
      Iqama No: 2456789012
      Nationality: Pakistan
      Type Of Visa: Work
    `;
    const result = parseVisaFields({ text });
    expect(result.passportNumber).toBe("AB1234567");
  });
});
