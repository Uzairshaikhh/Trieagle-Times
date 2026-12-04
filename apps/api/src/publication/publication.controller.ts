import { Controller, Get, NotFoundException, Param } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Public } from '../common/decorators/auth.decorators.js';
import { PrismaService } from '../prisma/prisma.service.js';

/** Public, read-only publication metadata used by the website and e-paper mastheads. */
@ApiTags('public')
@Controller('public/publications')
export class PublicationController {
  constructor(private readonly prisma: PrismaService) {}

  private readonly select = {
    slug: true,
    name: true,
    language: true,
    frequency: true,
    profile: {
      select: {
        mastheadTitle: true,
        tagline: true,
        sectionLabels: true,
        registrationNumber: true,
        registrationStatement: true,
        registrationVerified: true,
        footerText: true,
        publicationAddress: true,
      },
    },
    editions: { where: { isActive: true }, select: { slug: true, name: true, type: true, city: true, region: true }, orderBy: { sortOrder: 'asc' } },
  } as const;

  @Public()
  @Get()
  list() {
    return this.prisma.publication.findMany({ where: { isActive: true }, select: this.select, orderBy: [{ language: 'asc' }, { frequency: 'asc' }] });
  }

  @Public()
  @Get(':slug')
  async get(@Param('slug') slug: string) {
    const p = await this.prisma.publication.findFirst({ where: { slug, isActive: true }, select: this.select });
    if (!p) throw new NotFoundException();
    return p;
  }
}
