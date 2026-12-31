import { ApiProperty } from '@nestjs/swagger';
import { IsEmail, IsString, MaxLength, MinLength } from 'class-validator';

export class DeleteAccountDto {
  @ApiProperty({
    example: 'john@example.com',
    description: 'Email address for the authenticated account',
  })
  @IsEmail()
  email: string;

  @ApiProperty({
    example: 'SecurePass123!',
    description: 'Current password used to confirm account deletion',
  })
  @IsString()
  @MinLength(8)
  @MaxLength(128)
  password: string;
}
