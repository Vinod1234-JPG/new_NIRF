# Reproduced source formula issues

Original expressions remain unchanged. No correction is authorized by this audit.

| Source | Actual expression / observation | Treatment |
|---|---|---|
| TLR FSR Denominator_Locked B5 | SUM('SS UG-PG Data'!H5:H22), sheet extends to row 40 | Range limitation; not silently expanded |
| TLR FSR Denominator_Locked B6 | COUNTIF('SS PhD Data'!I5:I13,"Yes"), sheet extends to row 250 | Range limitation |
| RP FRQ Faculty Base B5/D5, B6/D6 | A5/15 and MAX(B5,C5); corresponding row 6 formulas; row 7 instead uses C7/E7 | Source column alignment inconsistent; pending semantic validation |
| RP Summary C16 | IFERROR(C16/3/'FRQ Faculty Base'!E5,0) | PENDING_CORRECTION, self-reference |
| RP Summary C18 | IFERROR(C18/3/'FRQ Faculty Base'!E5,0) | PENDING_CORRECTION, self-reference |
| GO Summary C5/C6/C8 | SUM of F/G/I rows 5:304; source sheet extends to row 800 | Range limitation |
| GO Summary C15 | MEDIANIFS over H5:H992 with J5:J992="Yes" | Compatibility and trusted equivalent not verified |
| GO Summary C17 | C17/3 | PENDING_CORRECTION, self-reference |
| OI summary | Full dependency and denominator validation outstanding | NOT_EVALUATED |
| PR Summary | Internal coverage/readiness | Never label as official perception score |

Source cached numeric values are not independent evidence of correctness. Full dependency propagation and analytical-metric definitions remain phase gates.
