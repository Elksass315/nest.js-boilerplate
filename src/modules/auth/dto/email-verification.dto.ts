import { ApiProperty } from '@nestjs/swagger';
import { IsString, IsUUID, Length, Matches } from 'class-validator';

export const REGISTRATION_TOKEN_EXAMPLE = 'example-registration-token-example-registration';
const REGISTRATION_TOKEN_DESCRIPTION =
  'Opaque secret returned only to the caller that started this registration attempt. ' +
  'It binds confirmation and resend to the credentials submitted with that attempt; ' +
  'treat it like a password and never log or share it.';

export class RegistrationIdentifierDto {
  @ApiProperty({ example: '7b3f8ed4-73ef-4afe-8703-b10dd32f3820', format: 'uuid' })
  @IsUUID('4')
  public registrationId!: string;

  @ApiProperty({
    example: REGISTRATION_TOKEN_EXAMPLE,
    description: REGISTRATION_TOKEN_DESCRIPTION,
    minLength: 40,
    maxLength: 64,
  })
  @IsString()
  @Length(40, 64)
  public registrationToken!: string;
}

export class ConfirmEmailVerificationDto extends RegistrationIdentifierDto {
  @ApiProperty({ example: '482913', pattern: '^\\d{6}$' })
  @IsString()
  @Matches(/^\d{6}$/)
  public code!: string;
}

export class RegistrationResponseDto {
  @ApiProperty({ example: '7b3f8ed4-73ef-4afe-8703-b10dd32f3820', format: 'uuid' })
  public registrationId!: string;

  @ApiProperty({ example: REGISTRATION_TOKEN_EXAMPLE, description: REGISTRATION_TOKEN_DESCRIPTION })
  public registrationToken!: string;

  @ApiProperty({ example: 600 })
  public verificationExpiresIn!: number;

  @ApiProperty({ example: 'Registration accepted; enter the code sent to your email' })
  public message!: string;
}

export class VerificationResendResponseDto {
  @ApiProperty({ example: 600 })
  public verificationExpiresIn!: number;

  @ApiProperty({ example: 'If the registration is eligible, a verification code will be sent' })
  public message!: string;
}
